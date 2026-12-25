import { execFile, spawn, type ChildProcess } from "node:child_process"
import { chmod, mkdir, mkdtemp, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type Page, chromium } from "@playwright/test"
import { claim, release } from "./away/cleanup.ts"
import { hotIn, longChats, profileOf } from "./idle/profile.ts"
import { type Group, type Sample, gitStarts, groupOf, newPids, perMinute, ptyHost, sample, spawnsBySite, traceCalls, traceFiles, traceWrites } from "./idle/proc.ts"
import { done, plan } from "./steps.ts"
import { type Home, seedHome, stopHome } from "./tour/seed.ts"
import { startBridge, stopBridge } from "./tour/shoot.ts"

const REPO = resolve(process.env.ROVE_IDLE_REPO ?? join(import.meta.dirname, "../../.."))
const ROVE_DIR = join(REPO, "packages/rove")
const SESSIONS = Number(process.env.ROVE_IDLE_SESSIONS ?? 100)
const SECONDS = Number(process.env.ROVE_IDLE_SECONDS ?? 300)
const TRACE_SECONDS = Number(process.env.ROVE_IDLE_TRACE_SECONDS ?? 20)
const CALLS_SECONDS = 10
const SETTLE_SECONDS = Number(process.env.ROVE_IDLE_SETTLE_SECONDS ?? 30)
const BUDGET_SECONDS = 840
const RUNNING = 5
const ARCHIVED = Math.floor(SESSIONS * 0.6)
const watched = process.argv.includes("watched")
const profiled = process.argv.includes("profile")
const fetching = process.argv.includes("fetching")
const outFlag = process.argv.indexOf("--out")
const out = resolve(outFlag >= 0 ? process.argv[outFlag + 1]! : join(REPO, ".scratch", "idle-cost"))
const gitLog = join(out, "git.jsonl")
const began = Date.now()
const profiles = join(out, "profiles")
const PROFILE = `--cpu-prof --cpu-prof-dir=${profiles}`
const log = (line: string) => console.log(line)
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

function call(h: Home, args: readonly string[]): Promise<Record<string, unknown>> {
  return new Promise((ok, fail) => {
    const child = spawn("bun", ["--conditions=browser", join(ROVE_DIR, "src/cli/rove.ts"), "api", ...args], {
      cwd: ROVE_DIR,
      env: h.env,
      stdio: ["ignore", "pipe", "pipe"],
    })
    let text = ""
    let err = ""
    child.stdout.on("data", (c) => (text += c))
    child.stderr.on("data", (c) => (err += c))
    child.on("close", (code) => {
      if (code !== 0) return fail(new Error(`rove api ${args.join(" ")} failed (${code}): ${err.slice(-400)}`))
      try {
        ok(JSON.parse(text))
      } catch {
        fail(new Error(`rove api ${args[0]} printed no JSON: ${text.slice(-200)}`))
      }
    })
  })
}

async function each<T>(items: readonly T[], at: number, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0
  await Promise.all(
    Array.from({ length: at }, async () => {
      while (next < items.length) await work(items[next++]!)
    }),
  )
}

async function seedSessions(h: Home, repo: string): Promise<{ idle: string[]; running: string[]; archived: string[] }> {
  const stand = join(h.home, "stand-in")
  await mkdir(stand, { recursive: true })
  await writeFile(join(stand, "claude"), `#!/bin/sh\nexec "${process.execPath}" "${join(import.meta.dirname, "away/claude.mjs")}" "$@"\n`)
  await writeFile(join(stand, "busy"), "#!/bin/sh\nwhile :; do date; sleep 1; done\n")
  await chmod(join(stand, "claude"), 0o755)
  await chmod(join(stand, "busy"), 0o755)
  stopHome(h)
  h.env.PATH = `${stand}:${h.env.PATH ?? ""}`
  h.env.ROVE_SPAWN_PROFILE = join(out, "spawn.jsonl")
  if (fetching) h.env.GIT_TRACE2_EVENT = gitLog
  await writeFile(h.env.ROVE_SPAWN_PROFILE, "")
  const state = join(h.home, ".config", "rove", "state.json")
  const json = JSON.parse(await Bun.file(state).text())
  await writeFile(state, `${JSON.stringify({ ...json, "engineCommand.claude": join(stand, "claude") }, null, 2)}\n`)

  const ids: string[] = []
  const running: string[] = []
  const add = async (i: number): Promise<void> => {
    const busy = i < RUNNING
    const made = await call(h, ["add", "--repo", repo, "--no-parent", "--title", `${busy ? "Running" : "Session"} ${i + 1}`, "--command", busy && !profiled ? "busy" : "claude", "--start"])
    const id = made.taskId as string
    await call(h, ["engine-report", "--task-id", id, "--tab", "tab-1", "--kind", busy ? "turn-start" : "turn-complete"])
    ;(busy ? running : ids).push(id)
  }
  if (profiled) h.env.BUN_OPTIONS = PROFILE
  await add(0)
  delete h.env.BUN_OPTIONS
  await each(Array.from({ length: SESSIONS - 1 }, (_, i) => i + 1), 4, add)
  const archived = ids.slice(0, ARCHIVED)
  for (let i = 0; i < archived.length; i += 20) await call(h, ["archive", "--task-ids", archived.slice(i, i + 20).join(",")])
  return { idle: ids.slice(ARCHIVED), running, archived }
}

function openTui(h: Home): ChildProcess {
  const entry = join(ROVE_DIR, "src/cli/rove.ts")
  return spawn("script", ["-qfec", `stty rows 45 cols 160; exec bun --conditions=browser ${entry}`, "/dev/null"], {
    cwd: h.root,
    env: h.env,
    stdio: ["pipe", "ignore", "ignore"],
  })
}

interface PageCost {
  readonly metrics: Record<string, number>
  readonly frames: Map<string, { count: number; bytes: number }>
}

async function watchPage(page: Page): Promise<{ read(): Promise<PageCost> }> {
  const frames = new Map<string, { count: number; bytes: number }>()
  const asked = new Map<string, string>()
  const note = (way: string, payload: string | Buffer): void => {
    const text = typeof payload === "string" ? payload.slice(0, 300) : ""
    const id = /"id":(\d+)/.exec(text)?.[1]
    const said = /"(?:event|op)":"([^"]+)"/.exec(text)?.[1]
    if (way === "sent" && id && said) asked.set(id, said)
    const reply = way === "got" && !said && id ? asked.get(id) : undefined
    const name = reply ? `reply to ${reply}` : `${way} ${said ?? (text ? "other" : "binary")}`
    const row = frames.get(name) ?? { count: 0, bytes: 0 }
    row.count++
    row.bytes += payload.length
    frames.set(name, row)
  }
  page.on("websocket", (ws) => {
    ws.on("framereceived", (f) => note("got", f.payload))
    ws.on("framesent", (f) => note("sent", f.payload))
  })
  await page.reload()
  await page.getByText("Running 1").first().waitFor({ timeout: 60_000 }).catch(() => {})
  const cdp = await page.context().newCDPSession(page)
  await cdp.send("Performance.enable")
  const wanted = ["ScriptDuration", "LayoutCount", "RecalcStyleCount", "TaskDuration", "LayoutDuration"]
  return {
    async read() {
      const { metrics } = await cdp.send("Performance.getMetrics")
      const picked = Object.fromEntries(metrics.filter((m) => wanted.includes(m.name)).map((m) => [m.name, m.value]))
      return { metrics: picked, frames: new Map([...frames].map(([k, v]) => [k, { ...v }])) }
    },
  }
}

function table(head: readonly string[], rows: readonly (readonly (string | number)[])[]): string {
  return [`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`, ...rows.map((r) => `| ${r.join(" | ")} |`)].join("\n")
}

function report(before: Sample, after: Sample, seconds: number): string {
  const groups = [...new Set([...after.keys()].map((pid) => after.get(pid)!.group))].sort()
  const rows = groups.map((group) => {
    const pids = [...after.keys()].filter((pid) => after.get(pid)!.group === group && before.has(pid))
    const sum = (pick: (pid: number) => number) => pids.reduce((n, pid) => n + pick(pid), 0)
    const delta = (key: "cpuMs" | "childMs" | "reads" | "writes" | "wakes") => sum((pid) => after.get(pid)![key] - before.get(pid)![key])
    return [
      group,
      pids.length,
      ((delta("cpuMs") / (seconds * 1000)) * 100).toFixed(2),
      (delta("cpuMs") / 1000).toFixed(1),
      (delta("childMs") / 1000).toFixed(1),
      Math.round(sum((pid) => after.get(pid)!.rssKb) / 1024),
      perMinute(delta("wakes"), seconds),
      perMinute(delta("reads"), seconds),
      perMinute(delta("writes"), seconds),
    ]
  })
  return table(["process", "count", "CPU %", "CPU s", "CPU s of the commands it ran", "RSS MB", "wakeups/min", "read calls/min", "write calls/min"], rows)
}

await mkdir(out, { recursive: true })
const root = await mkdtemp(join(tmpdir(), "rove-idle-"))
claim(root)
plan(4)
let home: Home | null = null
let bridge: Awaited<ReturnType<typeof startBridge>> | null = null
let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null
let tui: ChildProcess | null = null
let web: Awaited<ReturnType<typeof watchPage>> | null = null
let stopChats: (() => void) | null = null
let fetchTimer: ReturnType<typeof setInterval> | undefined
let code = 1
try {
  const version = (await Bun.file(join(ROVE_DIR, "package.json")).json()).version as string
  home = await seedHome("full", root, ROVE_DIR, version)
  const made = await seedSessions(home, join(root, "acme-api"))
  const listed = ((await call(home, ["list"])).tasks as unknown[]).length
  log(`sessions: ${made.idle.length} idle, ${made.running.length} running, ${made.archived.length} archived; list shows ${listed}; seeding took ${Math.round((Date.now() - began) / 1000)} s`)
  if (made.idle.length + made.running.length + made.archived.length !== SESSIONS) throw new Error("not every session was made")
  done()

  const seeded = home
  if (profiled) stopChats = await longChats((args) => call(seeded, args), home.home, made.running, made.idle.slice(0, 20))
  if (profiled) home.env.BUN_OPTIONS = PROFILE
  bridge = await startBridge(home)
  delete home.env.BUN_OPTIONS
  if (watched) {
    browser = await chromium.launch()
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    await page.goto(bridge.url)
    await page.getByText("Running 1").first().waitFor({ timeout: 60_000 }).catch(() => log("the page never showed the first session"))
    await page.screenshot({ path: join(out, "web.png") })
    web = await watchPage(page)
    tui = openTui(home)
  }
  done()

  if (fetching) fetchTimer = setInterval(() => execFile("git", ["-C", join(root, "acme-api"), "fetch", "-q", ".", "HEAD"], () => {}), 10_000)
  await sleep(SETTLE_SECONDS * 1000)
  const left = BUDGET_SECONDS - (Date.now() - began) / 1000 - (TRACE_SECONDS + CALLS_SECONDS * 2 + 6) * (watched ? 4 : 3) - 40
  const seconds = Math.max(30, Math.min(SECONDS, Math.floor(left)))
  if (seconds < SECONDS) log(`window cut to ${seconds} s: seeding left too little of the walk's time`)
  const roots = { self: process.pid, bridge: bridge.proc.pid ?? 0, tui: tui?.pid ?? null, host: ptyHost(REPO), repo: REPO }
  const group = (pid: number, cmd: string): Group | null => groupOf(pid, cmd, roots)
  const before = sample(group)
  const webBefore = await web?.read()
  const seen = new Map<number, string>()
  const t0 = Date.now()
  while (Date.now() - t0 < seconds * 1000) {
    await sleep(1000)
    newPids(seen, before)
  }
  const after = sample(group)
  const took = (Date.now() - t0) / 1000
  const webAfter = await web?.read()
  done()

  for (const name of ["daemon", "bridge", "pty-host"] as const)
    if (![...after.values()].some((row) => row.group === name)) throw new Error(`no ${name} was measured`)
  const parts = [
    `## Idle cost, ${watched ? "one web page and one TUI open" : "nobody watching"}, ${SESSIONS} sessions, ${Math.round(took)} s`,
    report(before, after, took),
    ...(fetching ? [`git status per minute, with one git fetch every 10 s: ${perMinute(gitStarts(gitLog, "status", t0, t0 + took * 1000), took)}`] : []),
    "### Processes started per minute (seen by polling /proc each second)",
    table(["command", "per minute"], [...countBy([...seen.values()])].slice(0, 15).map(([cmd, n]) => [cmd, perMinute(n, took)])),
    "### Spawns Rove recorded per minute",
    table(["site and command", "per minute"], spawnsBySite(home.env.ROVE_SPAWN_PROFILE!, t0, t0 + took * 1000).slice(0, 15).map(([what, n]) => [what, perMinute(n, took)])),
  ]
  if (tui) parts.push(`TUI still running at the end: ${tui.exitCode === null}`)
  if (webBefore && webAfter) {
    const frames = [...webAfter.frames].map(([name, at]) => {
      const was = webBefore.frames.get(name) ?? { count: 0, bytes: 0 }
      return [name, at.count - was.count, at.bytes - was.bytes] as const
    })
    parts.push(
      "### The web page, per minute",
      table(
        ["what", "per minute"],
        Object.keys(webAfter.metrics).map((key) => [key, perMinute(webAfter.metrics[key]! - (webBefore.metrics[key] ?? 0), took)]),
      ),
      "### Frames the page got from or sent to the bridge, per minute",
      table(
        ["frame", "count", "KB"],
        frames.filter(([, n]) => n > 0).sort((a, b) => b[2] - a[2]).slice(0, 15).map(([name, n, bytes]) => [name, perMinute(n, took), perMinute(bytes / 1024, took)]),
      ),
    )
  }
  for (const name of TRACE_SECONDS > 0 ? (["daemon", "bridge", "pty-host", "tui"] as const) : []) {
    const pid = [...after.keys()].find((p) => after.get(p)!.group === name)
    if (!pid) continue
    const rows = traceFiles(pid, TRACE_SECONDS, join(out, `${name}.strace`), root)
    parts.push(`### ${name}: file system calls per minute (strace, ${TRACE_SECONDS} s)`, rows ? table(["call", "per minute"], rows.slice(0, 25).map(([what, n]) => [what, perMinute(n, TRACE_SECONDS)])) : "strace could not attach")
    const calls = traceCalls(pid, CALLS_SECONDS, join(out, `${name}.calls`))
    if (calls) parts.push(`### ${name}: every system call per minute (strace, ${CALLS_SECONDS} s)`, table(["call", "per minute"], calls.slice(0, 12).map(([what, n]) => [what, perMinute(n, CALLS_SECONDS)])))
    const writes = traceWrites(pid, CALLS_SECONDS, join(out, `${name}.writes`))
    if (writes) parts.push(`### ${name}: what it wrote per minute, by message (strace, ${CALLS_SECONDS} s)`, table(["message", "per minute"], writes.slice(0, 15).map(([what, n]) => [what, perMinute(n, CALLS_SECONDS)])))
  }
  if (profiled) {
    stopChats?.()
    const from = Date.now() - t0
    const to = from - took * 1000
    const asked = Date.now()
    await stopBridge(bridge)
    const bridgeLate = Date.now() - asked
    bridge = null
    stopHome(home)
    const homeLate = Date.now() - asked
    for (const name of ["daemon", "bridge", "pty-host"] as const) {
      const pid = [...after.keys()].find((p) => after.get(p)!.group === name)!
      const profile = profileOf(profiles, pid)
      if (!profile) {
        parts.push(`### ${name}: no profile was written`)
        continue
      }
      const late = name === "bridge" ? bridgeLate : homeLate
      const hot = hotIn(profile, from + late, to)
      const rows = (key: "selfMs" | "totalMs") => hot.sort((a, b) => b[key] - a[key]).slice(0, 45).map((one) => [one.name, Math.round(one.selfMs), Math.round(one.totalMs)])
      for (const key of ["totalMs", "selfMs"] as const) parts.push(`### ${name}: where its time went, by ${key}`, table(["function", "own ms", "with callees ms"], rows(key)))
    }
  }
  const text = `${parts.join("\n\n")}\n`
  await writeFile(join(out, `idle-cost-${watched ? "watched" : "quiet"}.md`), text)
  log(text)
  done()
  code = 0
} catch (err) {
  log(`stopped: ${err instanceof Error ? err.stack : err}`)
} finally {
  clearInterval(fetchTimer)
  stopChats?.()
  tui?.kill("SIGTERM")
  await browser?.close().catch(() => {})
  if (bridge) await stopBridge(bridge).catch(() => {})
  if (home) stopHome(home)
  for (const p of await release(root, false)) log(`cleanup: ${p}`)
}
process.exit(code)

function countBy(items: readonly string[]): [string, number][] {
  const counts = new Map<string, number>()
  for (const item of items) counts.set(item, (counts.get(item) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1])
}
