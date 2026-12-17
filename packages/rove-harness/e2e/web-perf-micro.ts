import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { brotliCompressSync, gzipSync, constants as zlibConstants } from "node:zlib"
import { SwrCache } from "../../rove-bridge/src/ops/session/swr-cache.ts"
import { clearWebStaticCache, prewarmWebFiles, serveWebFile } from "../../rove-bridge/src/transport/web-static.ts"
import {
  type JsonlFold,
  clearJsonlWindowCache,
  readJsonlWindow,
} from "../../rove-core/src/engine/history/history-window.ts"
import type { Message } from "../../rove-core/src/types/engine.ts"
import type { SerializedTask } from "../../rove-daemon/src/daemon/contracts/protocol.ts"
import { RowStatusStore, type StatusSession } from "../../rove-daemon/src/daemon/stores/row-status-store.ts"
import type { BridgeClient } from "../../rove-web/src/bridge.ts"
import { remember, requestRemembered } from "../../rove-web/src/lib/remembered.ts"

export interface BundleMetrics {
  readonly eagerJsRawBytes: number
  readonly eagerJsGzBytes: number
  readonly eagerJsBrBytes: number
  readonly eagerCssRawBytes: number
  readonly sharedChunkBytes: number
  readonly ineffectiveDynamicImports: number
}

export interface MicroMetrics {
  readonly webStaticRamBrUs: number
  readonly webStaticRam304Us: number
  readonly readJsonlWindowColdMs: number
  readonly readJsonlWindowWarmUs: number
  readonly swrCacheExpiredStaleUs: number
  readonly rowStatusRecomputeMs: number
  readonly rememberedBurstWriteUs: number
  readonly rememberedFreshHitUs: number
}

const round2 = (n: number): number => Math.round(n * 100) / 100

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)] ?? 0
}

function parseIndexAssets(html: string): { js: string[]; css: string[] } {
  const js = new Set<string>()
  const css = new Set<string>()
  for (const m of html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"[^>]*>/gi)) {
    if (m[1]?.endsWith(".js")) js.add(m[1])
  }
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = m[0]
    const rel = /\brel="([^"]+)"/i.exec(tag)?.[1]
    const href = /\bhref="([^"]+)"/i.exec(tag)?.[1]
    if (!href) continue
    if (rel === "modulepreload" && href.endsWith(".js")) js.add(href)
    if (rel === "stylesheet" && href.endsWith(".css")) css.add(href)
  }
  return { js: [...js], css: [...css] }
}

export function measureBundle(
  webDir: string,
  noBuild: boolean,
): { readonly metrics: BundleMetrics; readonly distDir: string; readonly sharedAssetRel: string } {
  const distDir = join(webDir, "dist")
  let ineffectiveDynamicImports = 0
  if (!noBuild || !existsSync(join(distDir, "index.html"))) {
    const run = Bun.spawnSync(["bun", "run", "build"], { cwd: webDir, stdout: "pipe", stderr: "pipe" })
    if (run.exitCode !== 0) {
      const detail = `${run.stdout.toString()}\n${run.stderr.toString()}`.slice(-1200)
      throw new Error(`rove-web build failed (exit ${run.exitCode}):\n${detail}`)
    }
    const output = `${run.stdout.toString()}\n${run.stderr.toString()}`.replace(/\x1b\[[0-9;]*m/g, "")
    ineffectiveDynamicImports = (
      output.match(/is dynamically imported by[\s\S]*?also statically imported|INEFFECTIVE_DYNAMIC_IMPORT/gi) ?? []
    ).length
  }
  const html = readFileSync(join(distDir, "index.html"), "utf8")
  const { js, css } = parseIndexAssets(html)
  let eagerJsRawBytes = 0
  let eagerJsGzBytes = 0
  let eagerJsBrBytes = 0
  for (const rel of js) {
    const file = join(distDir, rel.replace(/^\/+/, ""))
    if (!existsSync(file)) continue
    const buf = readFileSync(file)
    eagerJsRawBytes += buf.byteLength
    eagerJsGzBytes += gzipSync(buf, { level: 6 }).byteLength
    eagerJsBrBytes += brotliCompressSync(buf, {
      params: {
        [zlibConstants.BROTLI_PARAM_QUALITY]: 6,
        [zlibConstants.BROTLI_PARAM_MODE]: zlibConstants.BROTLI_MODE_TEXT,
      },
    }).byteLength
  }
  let eagerCssRawBytes = 0
  for (const rel of css) {
    const file = join(distDir, rel.replace(/^\/+/, ""))
    if (!existsSync(file)) continue
    eagerCssRawBytes += statSync(file).size
  }
  const assetsDir = join(distDir, "assets")
  const assetFiles = existsSync(assetsDir) ? readdirSync(assetsDir) : []
  const sharedFiles = assetFiles.filter((f) => /^shared-.*\.js$/.test(f))
  const sharedChunkBytes = sharedFiles.reduce((sum, f) => sum + statSync(join(assetsDir, f)).size, 0)
  const fallbackJs = assetFiles
    .filter((f) => f.endsWith(".js"))
    .sort((a, b) => statSync(join(assetsDir, b)).size - statSync(join(assetsDir, a)).size)[0]
  const picked = sharedFiles[0] ?? fallbackJs
  if (!picked) throw new Error(`no built JS asset found under ${assetsDir}`)
  return {
    distDir,
    sharedAssetRel: `/assets/${picked}`,
    metrics: {
      eagerJsRawBytes,
      eagerJsGzBytes,
      eagerJsBrBytes,
      eagerCssRawBytes,
      sharedChunkBytes,
      ineffectiveDynamicImports,
    },
  }
}

async function benchWebStatic(
  distDir: string,
  sharedAssetRel: string,
): Promise<{ readonly webStaticRamBrUs: number; readonly webStaticRam304Us: number }> {
  clearWebStaticCache()
  try {
    await prewarmWebFiles({ root: distDir })
    const url = `http://127.0.0.1${sharedAssetRel}`
    const first = await serveWebFile({ root: distDir }, new Request(url, { headers: { "Accept-Encoding": "br" } }))
    if (!first || first.status !== 200 || first.headers.get("Content-Encoding") !== "br") {
      throw new Error(`expected prewarmed br response for ${sharedAssetRel}`)
    }
    const timingBr = first.headers.get("Server-Timing") ?? ""
    if (!timingBr.includes('desc="ram-br"')) {
      throw new Error(`expected ram-br Server-Timing, got: ${timingBr}`)
    }
    const etag = first.headers.get("ETag") ?? ""
    for (let i = 0; i < 20; i++) {
      await serveWebFile({ root: distDir }, new Request(url, { headers: { "Accept-Encoding": "br" } }))
    }
    const iters = 500
    const t0 = performance.now()
    for (let i = 0; i < iters; i++) {
      await serveWebFile({ root: distDir }, new Request(url, { headers: { "Accept-Encoding": "br" } }))
    }
    const webStaticRamBrUs = round2(((performance.now() - t0) * 1000) / iters)

    const check304 = await serveWebFile(
      { root: distDir },
      new Request(url, { headers: { "If-None-Match": etag, "Accept-Encoding": "br" } }),
    )
    if (!check304 || check304.status !== 304) throw new Error(`expected 304 for ${sharedAssetRel}`)
    for (let i = 0; i < 20; i++) {
      await serveWebFile(
        { root: distDir },
        new Request(url, { headers: { "If-None-Match": etag, "Accept-Encoding": "br" } }),
      )
    }
    const t1 = performance.now()
    for (let i = 0; i < iters; i++) {
      await serveWebFile(
        { root: distDir },
        new Request(url, { headers: { "If-None-Match": etag, "Accept-Encoding": "br" } }),
      )
    }
    const webStaticRam304Us = round2(((performance.now() - t1) * 1000) / iters)
    return { webStaticRamBrUs, webStaticRam304Us }
  } finally {
    clearWebStaticCache()
  }
}

async function benchJsonlWindow(): Promise<{
  readonly readJsonlWindowColdMs: number
  readonly readJsonlWindowWarmUs: number
}> {
  const dir = mkdtempSync(join(tmpdir(), "rove-web-perf-jsonl-"))
  const file = join(dir, "transcript.jsonl")
  try {
    const pad = "x".repeat(420)
    const lines: string[] = []
    for (let i = 0; i < 4000; i++) {
      const role = i % 2 === 0 ? "user" : "assistant"
      lines.push(
        JSON.stringify({
          role,
          timestamp: "2026-12-16T00:00:00.000Z",
          text: `turn ${String(i).padStart(5, "0")} ${pad}`,
        }),
      )
    }
    writeFileSync(file, `${lines.join("\n")}\n`)
    const fold: JsonlFold<Message[]> = {
      initial: () => [],
      step: (line, state) => {
        if (!line) return state
        try {
          const parsed = JSON.parse(line) as { role?: string; timestamp?: string; text?: string }
          if (parsed.text) {
            state.push({
              role: parsed.role === "user" ? "user" : "assistant",
              blocks: [{ type: "text", text: parsed.text }],
              timestamp: parsed.timestamp ?? "",
              sessionId: "bench",
            })
          }
        } catch {}
        return state
      },
      messages: (state) => state,
    }
    const coldSamples: number[] = []
    for (let i = 0; i < 7; i++) {
      clearJsonlWindowCache()
      const t0 = performance.now()
      const win = await readJsonlWindow(file, fold, { limit: 50 })
      const dt = performance.now() - t0
      if (win.messages.length < 50) throw new Error(`expected >=50 messages, got ${win.messages.length}`)
      coldSamples.push(dt)
    }
    for (let i = 0; i < 10; i++) await readJsonlWindow(file, fold, { limit: 50 })
    const warmIters = 200
    const tw0 = performance.now()
    for (let i = 0; i < warmIters; i++) await readJsonlWindow(file, fold, { limit: 50 })
    const readJsonlWindowWarmUs = round2(((performance.now() - tw0) * 1000) / warmIters)
    return {
      readJsonlWindowColdMs: round2(median(coldSamples)),
      readJsonlWindowWarmUs,
    }
  } finally {
    clearJsonlWindowCache()
    rmSync(dir, { recursive: true, force: true })
  }
}

async function benchSwrExpiredStale(): Promise<number> {
  const samples: number[] = []
  for (let round = 0; round < 5; round++) {
    let clock = 0
    const cache = new SwrCache<string, string>({
      maxEntries: 16,
      freshMs: 1_000,
      staleMs: 60_000,
      now: () => clock,
      name: "bench.swr",
    })
    cache.set("hot", "v0")
    clock = 2_000
    let done!: () => void
    const settled = new Promise<void>((r) => {
      done = r
    })
    const loader = () =>
      new Promise<string>((resolve) => {
        setTimeout(() => {
          resolve("v1")
          done()
        }, 25)
      })
    const t0 = performance.now()
    const replies = await Promise.all(Array.from({ length: 10 }, () => cache.get("hot", loader)))
    const elapsedUs = (performance.now() - t0) * 1000
    if (replies.some((v) => v !== "v0")) throw new Error("expected stale value v0")
    const st = cache.stats()
    if (st.staleHits !== 10 || st.refreshes !== 1) {
      throw new Error(`unexpected SwrCache stats: ${JSON.stringify(st)}`)
    }
    samples.push(elapsedUs)
    await settled
  }
  return round2(median(samples))
}

async function benchRowStatusRecompute(): Promise<number> {
  const tasks: SerializedTask[] = Array.from({ length: 100 }, (_, i) => ({
    id: `task-${i}`,
    kind: "task",
    title: `Task ${i}`,
    repo: "/bench/repo",
    status: "in_progress",
    branch: `feat/task-${i}`,
    vendor: "claude",
    worktreePath: `/bench/wt-${i}`,
    createdAt: "2026-12-16T00:00:00.000Z",
    updatedAt: "2026-12-16T00:00:00.000Z",
  })) as unknown as SerializedTask[]
  const sessions: StatusSession[] = []
  const events: Array<{ channel: string; payload: unknown }> = [{ channel: "task.snapshot", payload: { tasks } }]
  for (let i = 0; i < 100; i++) {
    for (let t = 1; t <= 3; t++) {
      sessions.push({ key: `task-${i}::tab-${t}`, alive: t !== 3, restored: t === 3 })
      events.push({
        channel: "engine-state",
        payload: { taskId: `task-${i}`, tabId: `tab-${t}`, state: t === 1 ? "running" : "idle", at: 1000 + i },
      })
    }
  }
  const listeners = new Set<(event: { channel: string; payload: unknown }) => void>()
  const store = new RowStatusStore({
    bus: {
      snapshot: () => events as never,
      onPublish: (fn) => {
        listeners.add(fn as never)
        return () => listeners.delete(fn as never)
      },
      publish: () => {},
    },
    listSessions: async () => sessions,
    readEpisode: async () => {},
    anyGui: () => true,
    now: () => 50_000,
  })
  try {
    await new Promise((r) => setTimeout(r, 0))
    const recompute = (store as unknown as { recompute(): void }).recompute.bind(store)
    for (let i = 0; i < 5; i++) {
      store.setEngine("task-0", "tab-1", i % 2 === 0 ? "claude" : "codex")
      recompute()
    }
    const samples: number[] = []
    for (let i = 0; i < 30; i++) {
      store.setEngine("task-0", "tab-1", i % 2 === 0 ? "claude" : "codex")
      const t0 = performance.now()
      recompute()
      samples.push(performance.now() - t0)
    }
    return round2(median(samples))
  } finally {
    store.close()
  }
}

async function benchRemembered(): Promise<{
  readonly rememberedBurstWriteUs: number
  readonly rememberedFreshHitUs: number
}> {
  const prevStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage")
  const mem = new Map<string, string>()
  const storage: Storage = {
    get length() {
      return mem.size
    },
    clear: () => mem.clear(),
    getItem: (k: string) => mem.get(k) ?? null,
    key: (i: number) => [...mem.keys()][i] ?? null,
    removeItem: (k: string) => {
      mem.delete(k)
    },
    setItem: (k: string, v: string) => {
      mem.set(k, String(v))
    },
  }
  Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true, writable: true })
  try {
    const client = {
      request: async () => ({ files: [] }),
    } as unknown as BridgeClient
    const payload = { files: Array.from({ length: 30 }, (_, i) => `src/module-${i}/index.ts`) }
    const burstSamples: number[] = []
    for (let round = 0; round < 10; round++) {
      const t0 = performance.now()
      for (let i = 0; i < 20; i++) {
        remember(client, "files.list", { taskId: `T-${i % 8}` }, payload)
      }
      burstSamples.push((performance.now() - t0) * 1000)
    }
    remember(client, "files.list", { taskId: "T-0" }, payload)
    for (let i = 0; i < 50; i++) {
      await requestRemembered(client, "files.list", { taskId: "T-0" }, { freshMs: 60_000 })
    }
    const hitIters = 1000
    const th0 = performance.now()
    for (let i = 0; i < hitIters; i++) {
      await requestRemembered(client, "files.list", { taskId: "T-0" }, { freshMs: 60_000 })
    }
    const rememberedFreshHitUs = round2(((performance.now() - th0) * 1000) / hitIters)
    return {
      rememberedBurstWriteUs: round2(median(burstSamples)),
      rememberedFreshHitUs,
    }
  } finally {
    if (prevStorage) Object.defineProperty(globalThis, "localStorage", prevStorage)
    else Reflect.deleteProperty(globalThis, "localStorage")
  }
}

export async function runMicroBenchmarks(distDir: string, sharedAssetRel: string): Promise<MicroMetrics> {
  const webStatic = await benchWebStatic(distDir, sharedAssetRel)
  const jsonl = await benchJsonlWindow()
  const swrCacheExpiredStaleUs = await benchSwrExpiredStale()
  const rowStatusRecomputeMs = await benchRowStatusRecompute()
  const remembered = await benchRemembered()
  return {
    ...webStatic,
    ...jsonl,
    swrCacheExpiredStaleUs,
    rowStatusRecomputeMs,
    ...remembered,
  }
}
