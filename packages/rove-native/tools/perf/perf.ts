#!/usr/bin/env bun
// Native (Go + MyGo) vs Electron desktop performance comparison.
// Usage: bun packages/rove-native/tools/perf/perf.ts [--out DIR] [--iterations 5] [--trial] [--only a,b]
import { execFileSync, spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import { mkdir, rm, writeFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { startPerfBridge, type BridgeHandle } from "./bridge.ts"
import { startSession, type SessionOptions, type SideName, type SideSession } from "./sessions.ts"
import {
  FrameRecorder,
  sampleProcessTree,
  sampleUsage,
  summarize,
  summarizeFrames,
  type SampledUsage,
} from "./stats.ts"

const REPO = resolve(import.meta.dirname, "../../../..")
const PERF_DIR = import.meta.dirname

interface Args {
  out: string
  iterations: number
  trial: boolean
  only: Set<string> | null
  idleMs: number
  soakMs: number
  scrollMs: number
  webDist: string
  nativeApp: string
  electronApp: string
  noBuild: boolean
  frameStats: boolean
  side: SideName | "both"
}

const ALL_SCENARIOS = ["startup", "long", "idle", "scroll", "stream", "typing", "term", "sidebar", "diff", "soak", "size"]

function parseArgs(argv: string[]): Args {
  const a: Args = {
    out: `/tmp/rove-perf-${Date.now()}`,
    iterations: 5,
    trial: false,
    only: null,
    idleMs: 60_000,
    soakMs: 600_000,
    scrollMs: 3_000,
    webDist: join(REPO, "packages/rove-web/dist"),
    nativeApp: "/tmp/native-perf-build/native-app/Rove Native Preview.app/Contents/MacOS/rove-native",
    electronApp: join(REPO, "packages/rove-desktop/release/mac-arm64/Rove.app"),
    noBuild: false,
    frameStats: false,
    side: "both",
  }
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i]
    const v = argv[i + 1]
    const num = (x: string | undefined, what: string) => {
      const n = Number(x)
      if (!Number.isFinite(n) || n < 0) throw new Error(`bad ${what}: ${x}`)
      return n
    }
    switch (k) {
      case "--out": a.out = resolve(v ?? ""); i++; break
      case "--iterations": a.iterations = num(v, "iterations"); i++; break
      case "--trial": a.trial = true; if (a.iterations === 5) a.iterations = 1; break
      case "--only": a.only = new Set((v ?? "").split(",").map((s) => s.trim()).filter(Boolean)); i++; break
      case "--idle-ms": a.idleMs = num(v, "idle-ms"); i++; break
      case "--soak-ms": a.soakMs = num(v, "soak-ms"); i++; break
      case "--scroll-ms": a.scrollMs = num(v, "scroll-ms"); i++; break
      case "--web-dist": a.webDist = resolve(v ?? ""); i++; break
      case "--native-app": a.nativeApp = resolve(v ?? ""); i++; break
      case "--electron-app": a.electronApp = resolve(v ?? ""); i++; break
      case "--no-build": a.noBuild = true; break
      case "--frame-stats": a.frameStats = true; break
      case "--side":
        if (v !== "native" && v !== "electron" && v !== "both") throw new Error(`bad side: ${v}`)
        a.side = v
        i++
        break
      case "--help": console.log("see README.md in packages/rove-native/tools/perf"); process.exit(0); break
      default: throw new Error(`unknown arg: ${k}`)
    }
  }
  return a
}

function enabled(args: Args, name: string): boolean {
  return args.only ? args.only.has(name) : true
}

function runBuild(args: Args): void {
  if (args.noBuild) return
  if (!existsSync(join(args.webDist, "index.html"))) {
    console.log("[build] rove-web")
    execFileSync("bun", ["run", "build"], { cwd: join(REPO, "packages/rove-web"), stdio: "inherit" })
  }
  if (!existsSync(args.electronApp)) {
    console.log("[build] rove-desktop")
    execFileSync("bun", ["run", "build"], { cwd: join(REPO, "packages/rove-desktop"), stdio: "inherit" })
    execFileSync("./node_modules/.bin/electron-builder", ["--mac", "--dir", "--arm64", "--publish", "never"], {
      cwd: join(REPO, "packages/rove-desktop"),
      env: { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: "false" },
      stdio: "inherit",
    })
  }
  if (!existsSync(args.nativeApp)) {
    console.log("[build] rove-native")
    const cache = dirname(dirname(appBundlePath(args.nativeApp)))
    mkdirSync(cache)
    const bin = join(cache, "rove-native")
    execFileSync("go", ["build", "-p", "4", "-o", bin, "."], {
      cwd: join(REPO, "packages/rove-native"),
      stdio: "inherit",
    })
    execFileSync("sh", ["internal/desktop/packaging/build-macos-app.sh", bin, join(cache, "native-app")], {
      cwd: join(REPO, "packages/rove-native"),
      stdio: "inherit",
    })
  }
}

function mkdirSync(p: string) {
  if (!existsSync(p)) execFileSync("mkdir", ["-p", p])
}

function ensureAppctl(outRoot: string): string {
  const cache = "/tmp/rove-perf-tools/appctl"
  const src = join(PERF_DIR, "appctl.swift")
  if (!existsSync(cache)) {
    mkdirSync("/tmp/rove-perf-tools")
    execFileSync("swiftc", ["-O", "-o", cache, src], { stdio: "inherit" })
  }
  return cache
}

async function freePort(): Promise<number> {
  const s = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("ok") })
  const p = s.port
  s.stop(true)
  return p
}

function add(m: Record<string, number>, key: string, value: number) {
  if (Number.isFinite(value)) m[key] = Math.round(value * 100) / 100
}

async function measureWheels(
  s: SideSession,
  sig: () => Promise<string>,
  x: number,
  y: number,
  dy: number,
  durationMs: number,
): Promise<{ intervals: number[]; elapsedMs: number }> {
  const rec = new FrameRecorder(sig, 2)
  rec.start()
  const end = performance.now() + durationMs
  let next = performance.now()
  while (performance.now() < end) {
    await s.wheel(x, y, dy)
    next += 16
    const wait = next - performance.now()
    if (wait > 0) await Bun.sleep(wait)
    else next = performance.now()
  }
  await Bun.sleep(250)
  return rec.stop()
}

function addFrameMetrics(m: Record<string, number>, prefix: string, res: { intervals: number[]; elapsedMs: number }) {
  const f = summarizeFrames(res.intervals, 20)
  add(m, `${prefix}.frameCount`, f.n)
  add(m, `${prefix}.frameMedianMs`, f.median)
  add(m, `${prefix}.frameP95Ms`, f.p95)
  add(m, `${prefix}.frameWorstMs`, f.max)
  add(m, `${prefix}.droppedPct`, f.droppedPercent)
}

async function sampleWhile<T>(pid: number, work: Promise<T>): Promise<{ value: T; usage: SampledUsage }> {
  const startWall = performance.now()
  const start = sampleProcessTree(pid)
  let peakKb = start.rssKb
  let last = start
  let settled = false
  let value!: T
  let failure: unknown
  const tracked = work.then(
    (v) => {
      value = v
      settled = true
    },
    (e) => {
      failure = e
      settled = true
    },
  )
  while (!settled) {
    await Bun.sleep(100)
    last = sampleProcessTree(pid)
    if (last.rssKb > peakKb) peakKb = last.rssKb
  }
  await tracked
  if (failure) throw failure
  const seconds = (performance.now() - startWall) / 1000
  const cpu = Math.max(0, last.cpuSeconds - start.cpuSeconds)
  const usage: SampledUsage = {
    seconds,
    avgCpuPercent: seconds > 0 ? (cpu / seconds) * 100 : 0,
    userCpuSeconds: cpu,
    peakRssMb: peakKb / 1024,
    endRssMb: last.rssKb / 1024,
    mainRssMb: last.mainRssKb / 1024,
    processCount: last.pids.length,
  }
  return { value, usage }
}

async function measureTyping(
  s: SideSession,
  text: string,
  value: () => Promise<string>,
): Promise<number[]> {
  const lat: number[] = []
  let prefix = ""
  for (const ch of text) {
    prefix += ch
    const t0 = performance.now()
    await s.insertText(ch)
    let ok = false
    while (performance.now() - t0 < 2500) {
      const got = await value()
      if (got.includes(prefix)) {
        ok = true
        break
      }
    }
    if (!ok) throw new Error(`typing never appeared: ${JSON.stringify(prefix)} (got ${JSON.stringify((await value()).slice(0, 60))})`)
    lat.push(performance.now() - t0)
  }
  return lat
}

async function measureTerminalTyping(s: SideSession, text: string): Promise<number[]> {
  const lat: number[] = []
  let prev = await s.captureHash()
  for (const ch of text) {
    const t0 = performance.now()
    await s.insertText(ch)
    let ok = false
    let hash = prev
    while (performance.now() - t0 < 1500) {
      hash = await s.captureHash()
      if (hash !== prev) {
        ok = true
        break
      }
    }
    if (ok) {
      lat.push(performance.now() - t0)
      prev = hash
    }
    await Bun.sleep(20)
  }
  return lat
}

async function runWarmScenarios(
  s: SideSession,
  args: Args,
  bridge: BridgeHandle,
  m: Record<string, number>,
  shots: string,
) {
  const side = s.side
  if (enabled(args, "long")) {
    const openMs = await s.openChat("long", "[M1499]")
    add(m, "long.openMs", openMs)
    const toShort = await s.openChat("short", "[M-SHORT-AST]")
    add(m, "switch.toShortMs", toShort)
    const toLong = await s.openChat("long", "[M1499]")
    add(m, "switch.toLongMs", toLong)
    await s.screenshot(join(shots, `${side}-long.png`)).catch(() => {})
  }
  if (enabled(args, "scroll")) {
    await s.openLong()
    const res = await measureWheels(s, () => s.chatSignature(), 900, 450, -140, args.scrollMs)
    addFrameMetrics(m, "scroll", res)
    await s.screenshot(join(shots, `${side}-scroll.png`)).catch(() => {})
  }
  if (enabled(args, "idle")) {
    await s.openLong()
    const u = await sampleUsage(s.pid, args.idleMs)
    add(m, "idleChat.cpuPct", u.avgCpuPercent)
    add(m, "idleChat.rssMb", u.endRssMb)
    add(m, "idleChat.peakRssMb", u.peakRssMb)
    add(m, "idleChat.processCount", u.processCount)
  }
  if (enabled(args, "diff")) {
    const openMs = await s.openDiffChanges()
    add(m, "diff.openMs", openMs)
    const res = await measureWheels(s, () => s.diffSignature(), 1250, 450, 120, args.scrollMs)
    addFrameMetrics(m, "diff", res)
    await s.screenshot(join(shots, `${side}-diff.png`)).catch(() => {})
  }
  if (enabled(args, "typing") || enabled(args, "term") || enabled(args, "idle")) {
    await s.openTerminal()
    if (enabled(args, "idle")) {
      const u = await sampleUsage(s.pid, args.idleMs)
      add(m, "idleTerm.cpuPct", u.avgCpuPercent)
      add(m, "idleTerm.rssMb", u.endRssMb)
      add(m, "idleTerm.peakRssMb", u.peakRssMb)
      add(m, "idleTerm.processCount", u.processCount)
    }
    if (enabled(args, "typing")) {
      await s.focusTerminal()
      await Bun.sleep(300)
      const lat = await measureTerminalTyping(s, "echo perf")
      const sum = summarize(lat)
      add(m, "typing.terminalSamples", sum.n)
      add(m, "typing.terminalMedianMs", sum.median)
      add(m, "typing.terminalP95Ms", sum.p95)
      add(m, "typing.terminalWorstMs", sum.max)
      await s.screenshot(join(shots, `${side}-terminal-typing.png`)).catch(() => {})
    }
    if (enabled(args, "term")) {
      const stream = "terminal::tab-1"
      const bulkUrl = `${bridge.url}ctl/term-bulk?task=terminal&tab=tab-1&lines=200000`
      const bulkPromise = fetch(bulkUrl).then((r) => r.json() as Promise<{ bytes: number; chunks: number; ms: number }>)
      const { value, usage } = await sampleWhile(s.pid, bulkPromise)
      add(m, "term.bulkReceiveMs", value.ms)
      add(m, "term.bulkBytes", value.bytes)
      add(m, "term.bulkChunks", value.chunks)
      add(m, "term.bulkCpuPct", usage.avgCpuPercent)
      add(m, "term.bulkPeakRssMb", usage.peakRssMb)
      add(m, "term.bulkEndRssMb", usage.endRssMb)
      void stream
      await Bun.sleep(500)
      const status = bridge.control.termStatus(stream)
      add(m, "term.bulkUnacked", status.unacked)
    }
  }
  if (enabled(args, "stream")) {
    await s.openChat("short", "[M-SHORT-AST]")
    const rec = new FrameRecorder(() => s.streamSignature(), 2)
    const streamPromise = fetch(`${bridge.url}ctl/stream?task=short&chunks=45&ms=33&chars=9000`).then((r) => r.json() as Promise<{ chunks: number; chars: number }>)
    rec.start()
    const { value, usage } = await sampleWhile(s.pid, streamPromise)
    await Bun.sleep(500)
    const res = rec.stop()
    add(m, "stream.cpuPct", usage.avgCpuPercent)
    add(m, "stream.peakRssMb", usage.peakRssMb)
    add(m, "stream.chunks", value.chunks)
    const f = summarizeFrames(res.intervals, 50)
    add(m, "stream.updateCount", f.n)
    add(m, "stream.updateMedianMs", f.median)
    add(m, "stream.updateP95Ms", f.p95)
    add(m, "stream.updateWorstMs", f.max)
    await s.screenshot(join(shots, `${side}-stream.png`)).catch(() => {})
  }
  if (enabled(args, "typing")) {
    await s.openChat("short", "[M-SHORT-AST]")
    await s.focusComposer()
    await Bun.sleep(150)
    const lat = await measureTyping(s, "The quick brown fox jumps", () => s.composerValue())
    const sum = summarize(lat)
    add(m, "typing.composerSamples", sum.n)
    add(m, "typing.composerMedianMs", sum.median)
    add(m, "typing.composerP95Ms", sum.p95)
    add(m, "typing.composerWorstMs", sum.max)
    await s.screenshot(join(shots, `${side}-composer-typing.png`)).catch(() => {})
  }
  if (enabled(args, "sidebar")) {
    await s.openChat("short", "[M-SHORT-AST]")
    const res = await measureWheels(s, () => s.railSignature(), 140, 450, 160, args.scrollMs)
    addFrameMetrics(m, "sidebar", res)
    await s.screenshot(join(shots, `${side}-sidebar.png`)).catch(() => {})
  }
  if (enabled(args, "idle")) {
    await s.openLong()
    await s.hide()
    const u = await sampleUsage(s.pid, args.idleMs)
    add(m, "idleBg.cpuPct", u.avgCpuPercent)
    add(m, "idleBg.rssMb", u.endRssMb)
    add(m, "idleBg.peakRssMb", u.peakRssMb)
    add(m, "idleBg.processCount", u.processCount)
    await s.show()
  }
  if (enabled(args, "soak")) {
    const startWall = performance.now()
    const first = sampleProcessTree(s.pid)
    let last = first
    let peak = first.rssKb
    let switched = false
    let lastSwitch = performance.now()
    const deadline = startWall + args.soakMs
    while (performance.now() < deadline) {
      const wheelEnd = Math.min(performance.now() + 750, deadline)
      while (performance.now() < wheelEnd) {
        await s.wheel(900, 450, switched ? -160 : 160)
        await Bun.sleep(16)
      }
      switched = !switched
      last = sampleProcessTree(s.pid)
      if (last.rssKb > peak) peak = last.rssKb
      if (performance.now() - lastSwitch > 20_000 && lastSwitch > 0) {
        lastSwitch = performance.now()
        await s.openChat("short", "[M-SHORT-AST]").catch(() => {})
        await s.openChat("long", "[M1499]").catch(() => {})
      }
    }
    last = sampleProcessTree(s.pid)
    if (last.rssKb > peak) peak = last.rssKb
    const seconds = (performance.now() - startWall) / 1000
    const cpu = Math.max(0, last.cpuSeconds - first.cpuSeconds)
    add(m, "soak.seconds", seconds)
    add(m, "soak.cpuPct", seconds > 0 ? (cpu / seconds) * 100 : 0)
    add(m, "soak.peakRssMb", peak / 1024)
    add(m, "soak.endRssMb", last.rssKb / 1024)
    await s.screenshot(join(shots, `${side}-soak.png`)).catch(() => {})
  }
}

function sideOptions(args: Args, side: SideName, root: string, logDir: string, tag: string, appctl: string): SessionOptions {
  return {
    side,
    root,
    url: "",
    appPath: side === "native" ? args.nativeApp : args.electronApp,
    appctl,
    preload: join(PERF_DIR, "electron-preload.cjs"),
    logDir,
    tag,
    size: { width: 1440, height: 900 },
    frameStats: args.frameStats,
  }
}

async function runSideIteration(
  args: Args,
  side: SideName,
  i: number,
  bridge: BridgeHandle,
  appctl: string,
  outRoot: string,
  shots: string,
): Promise<Record<string, number>> {
  const m: Record<string, number> = {}
  const base = join(outRoot, `run-${i}-${side}`)
  await mkdir(base, { recursive: true })
  const logDir = join(outRoot, "logs")
  await mkdir(logDir, { recursive: true })
  const appRoot = join(base, "app")
  await mkdir(appRoot, { recursive: true })
  if (enabled(args, "startup")) {
    const cold = await startSession({
      ...sideOptions(args, side, appRoot, logDir, `i${i}-${side}-cold`, appctl),
      url: bridge.url,
    })
    add(m, "startup.coldFirstFrameMs", cold.launchMs)
    add(m, "startup.coldTypableMs", cold.typableMs)
    await cold.screenshot(join(shots, `${side}-cold.png`)).catch(() => {})
    await cold.stop()
    await Bun.sleep(400)
  }
  const warm = await startSession({
    ...sideOptions(args, side, appRoot, logDir, `i${i}-${side}-warm`, appctl),
    url: bridge.url,
  })
  if (enabled(args, "startup")) {
    add(m, "startup.warmFirstFrameMs", warm.launchMs)
    add(m, "startup.warmTypableMs", warm.typableMs)
  }
  try {
    await runWarmScenarios(warm, args, bridge, m, shots)
  } finally {
    await warm.stop()
  }
  return m
}

function dirSizeKb(path: string): number {
  const r = spawnSync("du", ["-sk", path], { encoding: "utf8" })
  const n = Number(r.stdout.trim().split(/\s+/)[0])
  return Number.isFinite(n) ? n : 0
}

function appBundlePath(appPath: string): string {
  const idx = appPath.lastIndexOf(".app/Contents/MacOS/")
  return idx >= 0 ? appPath.slice(0, idx + 4) : appPath
}

const LABELS: Record<string, { label: string; unit: string; lower: boolean }> = {
  "startup.coldFirstFrameMs": { label: "Cold start → window/page available", unit: "ms", lower: true },
  "startup.coldTypableMs": { label: "Cold start → ready to type", unit: "ms", lower: true },
  "startup.warmFirstFrameMs": { label: "Warm start → window/page available", unit: "ms", lower: true },
  "startup.warmTypableMs": { label: "Warm start → ready to type", unit: "ms", lower: true },
  "long.openMs": { label: "Open 1500-message conversation", unit: "ms", lower: true },
  "switch.toShortMs": { label: "Switch long → short, new content painted", unit: "ms", lower: true },
  "switch.toLongMs": { label: "Switch short → long, new content painted", unit: "ms", lower: true },
  "idleChat.cpuPct": { label: "Idle chat 60s: CPU (avg, all processes)", unit: "% of one core", lower: true },
  "idleChat.rssMb": { label: "Idle chat 60s: memory end", unit: "MB", lower: true },
  "idleChat.peakRssMb": { label: "Idle chat 60s: memory peak", unit: "MB", lower: true },
  "idleTerm.cpuPct": { label: "Idle terminal 60s: CPU (avg, all processes)", unit: "% of one core", lower: true },
  "idleTerm.rssMb": { label: "Idle terminal 60s: memory end", unit: "MB", lower: true },
  "idleTerm.peakRssMb": { label: "Idle terminal 60s: memory peak", unit: "MB", lower: true },
  "idleBg.cpuPct": { label: "Idle background 60s: CPU (avg, all processes)", unit: "% of one core", lower: true },
  "idleBg.rssMb": { label: "Idle background 60s: memory end", unit: "MB", lower: true },
  "idleBg.peakRssMb": { label: "Idle background 60s: memory peak", unit: "MB", lower: true },
  "scroll.frameMedianMs": { label: "Long chat scroll: visible-paint interval median", unit: "ms", lower: true },
  "scroll.frameP95Ms": { label: "Long chat scroll: interval p95", unit: "ms", lower: true },
  "scroll.frameWorstMs": { label: "Long chat scroll: interval worst", unit: "ms", lower: true },
  "scroll.droppedPct": { label: "Long chat scroll: intervals > 20 ms", unit: "%", lower: true },
  "stream.cpuPct": { label: "Streaming reply: CPU (avg, all processes)", unit: "% of one core", lower: true },
  "stream.peakRssMb": { label: "Streaming reply: memory peak", unit: "MB", lower: true },
  "stream.updateMedianMs": { label: "Streaming reply: visible-update interval median", unit: "ms", lower: true },
  "stream.updateP95Ms": { label: "Streaming reply: visible-update interval p95", unit: "ms", lower: true },
  "stream.updateWorstMs": { label: "Streaming reply: visible-update interval worst", unit: "ms", lower: true },
  "typing.composerMedianMs": { label: "Composer keystroke → DOM/input value median", unit: "ms", lower: true },
  "typing.composerP95Ms": { label: "Composer keystroke → DOM/input value p95", unit: "ms", lower: true },
  "typing.composerWorstMs": { label: "Composer keystroke → DOM/input value worst", unit: "ms", lower: true },
  "typing.terminalMedianMs": { label: "Terminal keystroke → screen change median", unit: "ms", lower: true },
  "typing.terminalP95Ms": { label: "Terminal keystroke → screen change p95", unit: "ms", lower: true },
  "typing.terminalWorstMs": { label: "Terminal keystroke → screen change worst", unit: "ms", lower: true },
  "term.bulkReceiveMs": { label: "Terminal 200k lines: receive+drain time (server)", unit: "ms", lower: true },
  "term.bulkCpuPct": { label: "Terminal 200k lines: CPU (avg, all processes)", unit: "% of one core", lower: true },
  "term.bulkPeakRssMb": { label: "Terminal 200k lines: memory peak", unit: "MB", lower: true },
  "term.bulkEndRssMb": { label: "Terminal 200k lines: memory end", unit: "MB", lower: true },
  "sidebar.frameMedianMs": { label: "300-session sidebar scroll: interval median", unit: "ms", lower: true },
  "sidebar.frameP95Ms": { label: "300-session sidebar scroll: interval p95", unit: "ms", lower: true },
  "sidebar.frameWorstMs": { label: "300-session sidebar scroll: interval worst", unit: "ms", lower: true },
  "sidebar.droppedPct": { label: "300-session sidebar scroll: intervals > 20 ms", unit: "%", lower: true },
  "diff.openMs": { label: "Open 8000-line diff (panel click → content visible)", unit: "ms", lower: true },
  "diff.frameMedianMs": { label: "8000-line diff scroll: interval median", unit: "ms", lower: true },
  "diff.frameP95Ms": { label: "8000-line diff scroll: interval p95", unit: "ms", lower: true },
  "diff.frameWorstMs": { label: "8000-line diff scroll: interval worst", unit: "ms", lower: true },
  "diff.droppedPct": { label: "8000-line diff scroll: intervals > 20 ms", unit: "%", lower: true },
  "soak.peakRssMb": { label: "10-minute continuous use: memory peak", unit: "MB", lower: true },
  "soak.endRssMb": { label: "10-minute continuous use: memory end", unit: "MB", lower: true },
  "soak.cpuPct": { label: "10-minute continuous use: CPU (avg)", unit: "% of one core", lower: true },
}

interface MetricAgg {
  mean: number
  median: number
  worst: number
  values: number[]
}

function aggregate(values: number[]): MetricAgg {
  const s = summarize(values)
  return { mean: s.mean, median: s.median, worst: s.max, values }
}

function fmt(n: number): string {
  if (!Number.isFinite(n)) return "—"
  if (Math.abs(n) >= 100) return n.toFixed(0)
  if (Math.abs(n) >= 10) return n.toFixed(1)
  return n.toFixed(2)
}

function buildMarkdown(
  args: Args,
  results: Record<string, Record<string, MetricAgg>>,
  meta: Record<string, unknown>,
): string {
  const lines: string[] = []
  lines.push("# Native (Go + MyGo) vs Electron desktop — performance comparison")
  lines.push("")
  lines.push(`- Date: ${new Date().toISOString()}`)
  lines.push(`- Mode: ${args.trial ? "**TRIAL RUN — 试跑，不算数**" : "formal"} · iterations: ${args.iterations} · idle ${args.idleMs / 1000}s · soak ${args.soakMs / 1000}s · scroll ${args.scrollMs}ms`)
  lines.push(`- Branch/commit: ${meta.branch} ${meta.commit}`)
  lines.push(`- Native app: ${args.nativeApp}`)
  lines.push(`- Electron app: ${args.electronApp}`)
  lines.push(`- Web dist: ${args.webDist}`)
  lines.push("")
  if (args.trial) lines.push("> **试跑，不算数** — one iteration per item to prove the harness; numbers are not statistically meaningful.")
  lines.push("")
  lines.push("## Results (median over iterations; worst in parentheses)")
  lines.push("")
  lines.push("| Item | Unit | Native median (worst) | Electron median (worst) | Native / Electron | Lower |")
  lines.push("|---|---|---:|---:|---:|---|")
  const keys = [...new Set([...Object.keys(results.native ?? {}), ...Object.keys(results.electron ?? {})])].sort((a, b) => {
    const ia = ALL_SCENARIOS.findIndex((x) => a.startsWith(x))
    const ib = ALL_SCENARIOS.findIndex((x) => b.startsWith(x))
    return ia - ib || a.localeCompare(b)
  })
  const idleSec = `${Math.round(args.idleMs / 100) / 10}s`
  const soakSec = `${Math.round(args.soakMs / 100) / 10}s`
  for (const key of keys) {
    const metaLabel = LABELS[key]
    if (!metaLabel) continue
    const label = metaLabel.label.replaceAll("60s", idleSec).replace("10-minute continuous use", `Soak (${soakSec})`)
    const n = results.native?.[key]
    const e = results.electron?.[key]
    const ratio = n && e && e.median > 0 ? `${fmt(n.median / e.median)}×` : "—"
    lines.push(
      `| ${label} | ${metaLabel.unit} | ${n ? `${fmt(n.median)} (${fmt(n.worst)})` : "—"} | ${e ? `${fmt(e.median)} (${fmt(e.worst)})` : "—"} | ${ratio} | ${metaLabel.lower ? "lower" : "higher"} |`,
    )
  }
  lines.push("")
  lines.push("## What is and is not apples-to-apples")
  lines.push("")
  lines.push("- Both sides are production builds (Electron: electron-builder `--mac --dir --arm64`; Native: `build-macos-app.sh`), same 1440×900 content size, dark `claude` theme, fake bridge seeded with the same data, isolated temp HOME/userData/socket, launched without focus.")
  lines.push("- Chats: fake bridge returns all 1500 long-conversation messages on first `output.read` (ignores `limit`), so both sides materialize 1500 rows.")
  lines.push("- Frame intervals for scrolling/streaming are measured the same way on both sides: poll visible row signatures (bounds/DOM rects) and take intervals between changes. Native reads the automation tree; Electron evaluates DOM. Poll latency differs (native unix socket vs CDP) — bias is toward the side with the faster poll, and internals (MyGo frame durations vs Chromium compositor) are not measured.")
  lines.push("- Streaming visible-update intervals are not one-to-one: native's tree exposes text/bounds changes at roughly frame cadence (about 3× as many signature changes as the 45 chunks), while Electron's DOM commits once per chunk. Native's lower median interval therefore reflects more frequent signature changes, not necessarily faster painting; stream CPU and peak RSS are the directly comparable metrics.")
  lines.push("- Scroll/stream signature-poll methods do not measure actual paint cost; treat medians/worst as a consistent relative signal and re-check native with `--frame-stats` before drawing conclusions.")
  lines.push("- Startup first-frame endpoint: native = automation socket reports a window; Electron = CDP page is reachable. Both are coarse readiness markers, not a pixel-level first-present timestamp. Ready-to-type = first text input present in tree/DOM.")
  lines.push("- Idle: app is launched without focus (`NO_FOCUS` / `showInactive`); `background` is the app hidden via NSRunningApplication.hide(), not merely occluded. Foreground window not measured (owner rule: do not steal focus).")
  lines.push("- Terminal engine: fake bridge forces web pref `termEngine: xterm` (xterm.js DOM renderer) so CDP can drive/observe it. Production Electron defaults to Ghostty; this is a real difference from default Electron, and MyGo's native terminal vs xterm.js is a renderer difference, not just Electron vs Go.")
  lines.push("- Terminal keystroke → screen: both sides measured by PNG capture hash changing after one injected character. Native `capture` takes ~80 ms per call and often needs two calls after input (~140 ms measured), while Electron CDP screenshot is faster (~35 ms); this gap favours Electron. Cursor blink can also change the hash early. Treat this item as a coarse screen-change check, not a precise latency number.")
  lines.push("- Terminal 200k lines receive time is measured server-side from first byte sent to all client `term.ack`s (after parsing/write callback, before final paint). CPU/memory sums all app process-tree descendants; the shared Bun bridge is excluded.")
  lines.push("- Soak performs continuous wheel scrolling and occasional session switches; CPU is average over the whole window; memory is process-tree RSS summed (Electron includes GPU/renderer/helpers, native includes helper processes).")
  lines.push("- Cold start is a fresh temp user dir/process launch, not OS page-cache cold (no `purge`/sudo). Warm start reuses the same user dir immediately after cold stop.")
  if (args.frameStats) lines.push("- `--frame-stats`: native ran with `MYGO_FRAME_STATS=all`, which calls `runtime.ReadMemStats` per frame and distorts timing; use only for diagnostics.")
  lines.push("")
  lines.push("## Notes for Rivet / follow-ups")
  lines.push("")
  lines.push("- Any metric where Native is slower should be re-checked with native internal frame stats (`--frame-stats`) and a proper first-paint timestamp (ScreenCaptureKit/lifecycle events) before drawing conclusions.")
  lines.push("")
  return lines.join("\n")
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  runBuild(args)
  const out = args.out
  const shots = join(out, "screenshots")
  await mkdir(shots, { recursive: true })
  const appctl = ensureAppctl(out)
  const port = await freePort()
  const bridge = await startPerfBridge({ port, webDist: args.webDist })
  console.log(`[perf] bridge ${bridge.url} out=${out}`)
  const all: Record<string, Record<string, number[]>> = { native: {}, electron: {} }
  let sizeMetrics: Record<string, number> = {}
  if (enabled(args, "size")) {
    const nativeMb = dirSizeKb(appBundlePath(args.nativeApp)) / 1024
    const electronMb = dirSizeKb(appBundlePath(args.electronApp)) / 1024
    sizeMetrics = { "size.nativeMb": nativeMb, "size.electronMb": electronMb }
    console.log(`[perf] installer/app bundle: native=${nativeMb.toFixed(1)}MB electron=${electronMb.toFixed(1)}MB`)
  }
  const onlySize = args.only !== null && args.only.size === 1 && args.only.has("size")
  try {
    for (let i = 0; i < (onlySize ? 0 : args.iterations); i++) {
      const baseOrder: SideName[] = i % 2 === 0 ? ["native", "electron"] : ["electron", "native"]
      const order = args.side === "both" ? baseOrder : baseOrder.filter((x) => x === args.side)
      for (const side of order) {
        console.log(`[perf] iteration ${i + 1}/${args.iterations} ${side} ...`)
        const m = await runSideIteration(args, side, i, bridge, appctl, out, shots)
        for (const [k, v] of Object.entries(m)) {
          ;(all[side][k] ??= []).push(v)
        }
        console.log(`[perf] iteration ${i + 1} ${side} done (${Object.keys(m).length} metrics)`)
      }
    }
  } finally {
    bridge.close()
  }
  const branch = spawnSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd: REPO, encoding: "utf8" }).stdout.trim()
  const commit = spawnSync("git", ["rev-parse", "--short", "HEAD"], { cwd: REPO, encoding: "utf8" }).stdout.trim()
  const meta = { branch, commit, args, sizeMetrics }
  const results: Record<string, Record<string, MetricAgg>> = { native: {}, electron: {} }
  for (const side of ["native", "electron"] as const) {
    for (const [k, values] of Object.entries(all[side])) results[side][k] = aggregate(values)
  }
  await writeFile(join(out, "raw.json"), JSON.stringify({ meta, results }, null, 2) + "\n")
  await writeFile(join(out, "REPORT.md"), buildMarkdown(args, results, meta) + "\n")
  const md = buildMarkdown(args, results, meta)
  const sizeMd = enabled(args, "size")
    ? `\n## Bundle size\n\nNative app: ${sizeMetrics["size.nativeMb"]?.toFixed(1)} MB · Electron app: ${sizeMetrics["size.electronMb"]?.toFixed(1)} MB\n`
    : ""
  await writeFile(join(out, "REPORT.md"), md + sizeMd)
  console.log(`[perf] wrote ${join(out, "REPORT.md")} and ${join(out, "raw.json")}`)
}

await main().catch((err) => {
  console.error("[perf] failed:", err)
  process.exit(1)
})
