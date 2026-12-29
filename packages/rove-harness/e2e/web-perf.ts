import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { chromium, type Page } from "@playwright/test"
import { clearWebStaticCache, prewarmWebFiles, serveWebFile } from "../../rove-bridge/src/transport/web-static.ts"
import { measureBundle, runMicroBenchmarks } from "./web-perf-micro.ts"

interface PerfStat {
  readonly count: number
  readonly p50: number
  readonly p95: number
  readonly max: number
  readonly lastMs: number
  readonly sources: Readonly<Record<string, number>>
}

interface PerfEntry {
  readonly name: string
  readonly ms: number
  readonly at: number
  readonly source?: string
  readonly detail?: Readonly<Record<string, string | number | boolean>>
}

interface PerfGlobal {
  readonly summary: (prefix?: string) => Record<string, PerfStat>
  readonly entries: (prefix?: string) => PerfEntry[]
  readonly reset: () => void
}

interface ReportFile {
  readonly timestamp: string
  readonly mode: "fast" | "full"
  readonly metrics: Record<string, number>
  readonly perfSummary?: Record<string, PerfStat>
  readonly httpServerTiming?: Readonly<Record<string, string>>
}

const HARNESS_DIR = resolve(import.meta.dirname, "..")
const REPO_ROOT = resolve(HARNESS_DIR, "..", "..")
const WEB_DIR = resolve(REPO_ROOT, "packages", "rove-web")

const args = process.argv.slice(2)
const fast = args.includes("--fast")
const noBuild = args.includes("--no-build")
const failOnRegression = args.includes("--fail-on-regression")
const baselineArg = args.find((a) => a.startsWith("--baseline="))?.slice("--baseline=".length)
const outArg = args.find((a) => a.startsWith("--out="))?.slice("--out=".length)
const stamp = new Date().toISOString().replaceAll(":", "-").replace(/\.\d+Z$/, "Z")
const outPath = resolve(outArg ?? join(REPO_ROOT, ".scratch", "web-perf", `${stamp}.json`))
const baselinePath = baselineArg ? resolve(baselineArg) : undefined

const round2 = (n: number): number => Math.round(n * 100) / 100
const isBundleMetric = (key: string): boolean => key.endsWith("Bytes") || key === "ineffectiveDynamicImports"

function formatValue(key: string, value: number): string {
  if (key.endsWith("Bytes")) {
    if (value >= 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(2)} MB`
    if (value >= 1024) return `${(value / 1024).toFixed(1)} kB`
    return `${value} B`
  }
  if (key.endsWith("Us")) return `${value.toFixed(2)} µs`
  if (key.endsWith("Ms")) return `${value.toFixed(2)} ms`
  return String(value)
}

function formatTable(rows: readonly (readonly string[])[]): string {
  const widths = rows[0]?.map((_, col) => Math.max(...rows.map((r) => (r[col] ?? "").length))) ?? []
  const pad = (row: readonly string[]) =>
    `| ${row.map((cell, i) => (i === 0 ? cell.padEnd(widths[i] ?? 0) : cell.padStart(widths[i] ?? 0))).join(" | ")} |`
  const sep = `| ${widths.map((w, i) => (i === 0 ? "-".repeat(w) : `${"-".repeat(Math.max(1, w - 1))}:`)).join(" | ")} |`
  return [pad(rows[0] ?? []), sep, ...rows.slice(1).map(pad)].join("\n")
}

async function verifyHttpServerTiming(
  distDir: string,
  sharedAssetRel: string,
): Promise<{ readonly headers: Record<string, string>; readonly httpStaticRamBrMs: number }> {
  clearWebStaticCache()
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: async (req) => (await serveWebFile({ root: distDir }, req)) ?? new Response("not found", { status: 404 }),
  })
  try {
    const base = `http://127.0.0.1:${server.port}`
    const coldIndex = await fetch(`${base}/`, { headers: { "Accept-Encoding": "br" } })
    const coldHeader = coldIndex.headers.get("server-timing") ?? ""
    if (!/^static;desc="disk";dur=\d+\.\d{2}$/.test(coldHeader)) {
      throw new Error(`expected cold disk Server-Timing on /, got: ${coldHeader}`)
    }
    await prewarmWebFiles({ root: distDir })
    const t0 = performance.now()
    const warmAsset = await fetch(`${base}${sharedAssetRel}`, { headers: { "Accept-Encoding": "br" } })
    const httpStaticRamBrMs = round2(performance.now() - t0)
    const warmHeader = warmAsset.headers.get("server-timing") ?? ""
    if (!/^static;desc="ram-br";dur=\d+\.\d{2}$/.test(warmHeader)) {
      throw new Error(`expected ram-br Server-Timing on ${sharedAssetRel}, got: ${warmHeader}`)
    }
    const etag = warmAsset.headers.get("etag") ?? ""
    const notMod = await fetch(`${base}${sharedAssetRel}`, {
      headers: { "If-None-Match": etag, "Accept-Encoding": "br" },
    })
    const header304 = notMod.headers.get("server-timing") ?? ""
    if (notMod.status !== 304 || !/^static;desc="ram-304";dur=\d+\.\d{2}$/.test(header304)) {
      throw new Error(`expected 304 ram-304 Server-Timing, got status=${notMod.status} header=${header304}`)
    }
    return {
      headers: { coldIndex: coldHeader, warmAssetBr: warmHeader, warmAsset304: header304 },
      httpStaticRamBrMs,
    }
  } finally {
    server.stop(true)
    clearWebStaticCache()
  }
}

async function startViteDemo(): Promise<{ readonly url: string; readonly stop: () => void }> {
  const proc = Bun.spawn(["bunx", "vite", "dev", "--host", "127.0.0.1"], {
    cwd: WEB_DIR,
    stdout: "pipe",
    stderr: "pipe",
  })
  const decoder = new TextDecoder()
  let seen = ""
  let origin = ""
  const timeout = setTimeout(() => proc.kill(), 20_000)
  try {
    for await (const chunk of proc.stdout) {
      seen += decoder.decode(chunk).replace(/\x1b\[[0-9;]*m/g, "")
      const match = /Local:\s+(http:\/\/\S+?)\/?\s/.exec(seen)
      if (match?.[1]) {
        origin = match[1]
        break
      }
    }
  } finally {
    clearTimeout(timeout)
  }
  if (!origin) {
    proc.kill()
    throw new Error(`vite dev did not start:\n${seen}`)
  }
  return {
    url: `${origin}/demo.html?bots`,
    stop: () => {
      proc.kill()
    },
  }
}

async function readPerfSummary(page: Page, prefix?: string): Promise<Record<string, PerfStat>> {
  return page.evaluate((p) => {
    const perf = (window as unknown as { __rovePerf?: PerfGlobal }).__rovePerf
    return perf ? perf.summary(p) : {}
  }, prefix)
}

async function readPerfEntries(page: Page, prefix?: string): Promise<PerfEntry[]> {
  return page.evaluate((p) => {
    const perf = (window as unknown as { __rovePerf?: PerfGlobal }).__rovePerf
    return perf ? perf.entries(p) : []
  }, prefix)
}

async function readFcpMs(page: Page): Promise<number> {
  return page.evaluate(() => {
    const entry = performance.getEntriesByName("first-contentful-paint")[0]
    return entry ? entry.startTime : 0
  })
}

async function dismissDialogs(page: Page): Promise<void> {
  for (let i = 0; i < 3 && (await page.getByRole("dialog").count()); i++) {
    await page.getByRole("dialog").first().getByRole("button").last().click()
  }
}

async function waitForSpan(page: Page, prefix: string, timeoutMs = 6000): Promise<PerfEntry | null> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const entries = await readPerfEntries(page, prefix)
    const hit = entries.at(-1)
    if (hit) return hit
    await page.waitForTimeout(25)
  }
  return null
}

async function measureViewSwitch(
  page: Page,
  action: () => Promise<void>,
  ready: () => Promise<void>,
  spanPrefix: string,
  into: Record<string, PerfStat>,
): Promise<number> {
  await page.evaluate(() => (window as unknown as { __rovePerf?: PerfGlobal }).__rovePerf?.reset())
  const t0 = performance.now()
  await action()
  await ready()
  const wallMs = performance.now() - t0
  const hit = await waitForSpan(page, spanPrefix, 400)
  Object.assign(into, await readPerfSummary(page))
  return round2(hit ? hit.ms : wallMs)
}

async function openPalettePage(page: Page, query: string): Promise<void> {
  const rail = page.locator(".rail").first()
  await rail.focus()
  await page.keyboard.press("Control+a")
  await page.keyboard.press("/")
  const input = page.locator(".palette input").first()
  await input.waitFor({ timeout: 5000 })
  await input.fill(query)
  await page.keyboard.press("Enter")
}

async function runBrowserSuite(
  distDir: string,
  sharedAssetRel: string,
): Promise<{
  readonly metrics: Record<string, number>
  readonly perfSummary: Record<string, PerfStat>
  readonly httpServerTiming: Record<string, string>
}> {
  const http = await verifyHttpServerTiming(distDir, sharedAssetRel)
  const vite = await startViteDemo()
  const browser = await chromium.launch({ headless: true })
  const metrics: Record<string, number> = {
    httpStaticRamBrMs: http.httpStaticRamBrMs,
  }
  const mergedSummary: Record<string, PerfStat> = {}
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await ctx.newPage()
    page.setDefaultTimeout(15_000)

    const coldStart = performance.now()
    await page.goto(vite.url, { waitUntil: "domcontentloaded" })
    await page.getByText("Yuzu").first().waitFor({ timeout: 15_000 })
    const coldTasksSpan = await waitForSpan(page, "boot:tasks-live", 4000)
    await page.waitForTimeout(200)
    const coldSummary = await readPerfSummary(page)
    Object.assign(mergedSummary, coldSummary)
    metrics.browserColdFcpMs = round2(await readFcpMs(page))
    metrics.browserColdTasksLiveMs = round2(coldTasksSpan?.ms ?? performance.now() - coldStart)
    if (coldSummary["boot:ws-open"]) metrics.browserColdWsOpenMs = round2(coldSummary["boot:ws-open"].lastMs)

    const warmStart = performance.now()
    await page.reload({ waitUntil: "domcontentloaded" })
    await page.getByText("Yuzu").first().waitFor({ timeout: 15_000 })
    const warmSwrSpan = await waitForSpan(page, "boot:swr-hydrate", 3000)
    const warmTasksSpan = await waitForSpan(page, "boot:tasks-live", 4000)
    await page.waitForTimeout(200)
    const warmSummary = await readPerfSummary(page)
    for (const [k, v] of Object.entries(warmSummary)) mergedSummary[`warm:${k}`] = v
    metrics.browserWarmFcpMs = round2(await readFcpMs(page))
    if (warmSwrSpan) metrics.browserWarmSwrHydrateMs = round2(warmSwrSpan.ms)
    metrics.browserWarmTasksLiveMs = round2(warmTasksSpan?.ms ?? performance.now() - warmStart)

    await dismissDialogs(page)

    const yuzu = page.getByRole("button", { name: /Yuzu/ }).first()
    const alfred = page.getByRole("button", { name: /Alfred/ }).first()
    await page.evaluate(() => (window as unknown as { __rovePerf?: PerfGlobal }).__rovePerf?.reset())
    const coldClickT0 = performance.now()
    await yuzu.click()
    await page.locator('[data-tp-part="entry"]').first().waitFor({ timeout: 10_000 })
    const coldPaint = await waitForSpan(page, "session:transcript-paint", 2000)
    metrics.browserSessionColdClickMs = round2(coldPaint?.ms ?? performance.now() - coldClickT0)

    await alfred.click()
    await page.waitForTimeout(250)

    await page.evaluate(() => (window as unknown as { __rovePerf?: PerfGlobal }).__rovePerf?.reset())
    const warmClickT0 = performance.now()
    await yuzu.click()
    await page.locator('[data-tp-part="entry"]').first().waitFor({ timeout: 10_000 })
    const warmPaint = await waitForSpan(page, "session:transcript-paint", 2000)
    metrics.browserSessionWarmClickMs = round2(warmPaint?.ms ?? performance.now() - warmClickT0)

    const codeTask = page.getByText("Retry failed charges").first()
    await codeTask.click()
    await page.waitForTimeout(250)

    metrics.browserViewDiffMs = await measureViewSwitch(
      page,
      async () => {
        await page.locator("[data-block-add]").first().click()
        await page.getByRole("menuitem", { name: "Diff", exact: true }).click()
      },
      async () => {
        await page.locator("section[data-kind='diff']").first().waitFor({ timeout: 5000 })
      },
      "view:open:diff.files",
      mergedSummary,
    )

    metrics.browserViewFilesMs = await measureViewSwitch(
      page,
      async () => {
        await page.locator("[data-block-add]").first().click()
        await page.getByRole("menuitem", { name: "Files", exact: true }).click()
      },
      async () => {
        await page.locator("section[data-kind='files']").first().waitFor({ timeout: 5000 })
      },
      "view:open:files.list",
      mergedSummary,
    )

    metrics.browserViewRoutinesMs = await measureViewSwitch(
      page,
      async () => {
        await page.getByRole("button", { name: /^Routines/ }).first().click()
      },
      async () => {
        await page.locator('[data-tp-region="workspace"]').first().waitFor({ timeout: 5000 })
      },
      "view:open:routine.list",
      mergedSummary,
    )

    metrics.browserViewKanbanMs = await measureViewSwitch(
      page,
      async () => {
        await page.getByRole("button", { name: /^Kanban/ }).first().click()
      },
      async () => {
        await page.locator('[data-tp-region="workspace"]').first().waitFor({ timeout: 5000 })
      },
      "view:open:kanban.boards",
      mergedSummary,
    )

    metrics.browserViewWorktreesMs = await measureViewSwitch(
      page,
      async () => {
        await yuzu.focus()
        await page.keyboard.press("x")
      },
      async () => {
        await page.locator('[data-tp-region="workspace"]').first().waitFor({ timeout: 5000 })
      },
      "view:open:worktrees.list",
      mergedSummary,
    )

    metrics.browserViewUsageMs = await measureViewSwitch(
      page,
      async () => {
        await openPalettePage(page, "Usage")
      },
      async () => {
        await page.locator('[data-tp-region="workspace"]').first().waitFor({ timeout: 5000 })
      },
      "view:open:usage.receipt",
      mergedSummary,
    )

    const tailSummary = await readPerfSummary(page)
    for (const [k, v] of Object.entries(tailSummary)) mergedSummary[k] = v

    await ctx.close()
  } finally {
    await browser.close()
    vite.stop()
  }
  return { metrics, perfSummary: mergedSummary, httpServerTiming: http.headers }
}

function compareWithBaseline(
  baseline: Readonly<Record<string, number>>,
  current: Readonly<Record<string, number>>,
): { readonly table: string; readonly regressions: string[] } {
  const rows: string[][] = [["Metric", "Before", "After", "Delta / Speedup", "Status"]]
  const regressions: string[] = []
  const keys = Object.keys(current).sort()
  for (const key of keys) {
    const after = current[key] as number
    const before = baseline[key]
    if (before === undefined) {
      rows.push([key, "—", formatValue(key, after), "new", ""])
      continue
    }
    const diff = after - before
    const pct = before > 0 ? (diff / before) * 100 : 0
    const threshold = isBundleMetric(key) ? 5 : 15
    let deltaText = `${diff >= 0 ? "+" : ""}${pct.toFixed(1)}%`
    if (!isBundleMetric(key) && before > 0 && after > 0) {
      if (after < before * 0.85) deltaText = `${(before / after).toFixed(2)}x faster (${pct.toFixed(1)}%)`
      else if (after > before * 1.15) deltaText = `${(after / before).toFixed(2)}x slower (+${pct.toFixed(1)}%)`
    }
    let status = "ok"
    if (before > 0 && pct > threshold) {
      status = "REGRESS"
      regressions.push(`${key}: ${formatValue(key, before)} -> ${formatValue(key, after)} (+${pct.toFixed(1)}%)`)
    } else if (before > 0 && pct < -threshold) {
      status = "FASTER"
    }
    rows.push([key, formatValue(key, before), formatValue(key, after), deltaText, status])
  }
  return { table: formatTable(rows), regressions }
}

const started = performance.now()
const bundle = measureBundle(WEB_DIR, noBuild)
const micro = await runMicroBenchmarks(bundle.distDir, bundle.sharedAssetRel)
const metrics: Record<string, number> = {
  ...bundle.metrics,
  ...micro,
}

let perfSummary: Record<string, PerfStat> | undefined
let httpServerTiming: Record<string, string> | undefined
if (!fast) {
  const browserRes = await runBrowserSuite(bundle.distDir, bundle.sharedAssetRel)
  Object.assign(metrics, browserRes.metrics)
  perfSummary = browserRes.perfSummary
  httpServerTiming = browserRes.httpServerTiming
}

const report: ReportFile = {
  timestamp: new Date().toISOString(),
  mode: fast ? "fast" : "full",
  metrics,
  ...(perfSummary ? { perfSummary } : {}),
  ...(httpServerTiming ? { httpServerTiming } : {}),
}
mkdirSync(dirname(outPath), { recursive: true })
writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`)

if (baselinePath && existsSync(baselinePath)) {
  const parsed = JSON.parse(readFileSync(baselinePath, "utf8")) as ReportFile | Record<string, number>
  const baseMetrics = "metrics" in parsed && typeof parsed.metrics === "object" ? parsed.metrics : parsed
  const { table, regressions } = compareWithBaseline(baseMetrics as Record<string, number>, metrics)
  console.log(table)
  if (regressions.length > 0) {
    console.log(`\nRegressions (${regressions.length}):\n${regressions.map((r) => `  - ${r}`).join("\n")}`)
    if (failOnRegression) process.exit(1)
  }
} else {
  const rows: string[][] = [["Metric", "Value"]]
  for (const key of Object.keys(metrics).sort()) {
    rows.push([key, formatValue(key, metrics[key] as number)])
  }
  console.log(formatTable(rows))
}

console.log(`\nmode=${report.mode} elapsed=${((performance.now() - started) / 1000).toFixed(2)}s report=${outPath}`)
