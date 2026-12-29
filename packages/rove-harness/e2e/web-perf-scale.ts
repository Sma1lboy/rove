import { appendFileSync, mkdirSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { type Browser, type BrowserContext, type CDPSession, type Page, chromium } from "@playwright/test"
import { createScaleHome } from "./web-perf-scale-home.ts"

const HERE = resolve(import.meta.dirname, "../../..")
const arg = (name: string, fallback: string): string =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback
const RUNS = Number(arg("runs", "5"))
const REPO_ROOT = resolve(arg("root", HERE))
const PORT = arg("port", "7993")
const OUT = resolve(arg("out", join(HERE, ".scratch", "web-perf", "scale.json")))
const SIZE = {
  live: Number(arg("live", "75")),
  archived: Number(arg("archived", "685")),
  bigTranscripts: 3,
  bigMb: Number(arg("mb", "12")),
}
const VIEWS = {
  desktop: { width: 1440, height: 900, cpu: 1 },
  phone: { width: 390, height: 844, cpu: 4 },
} as const

const quantile = (values: readonly number[], q: number): number => {
  const sorted = [...values].sort((a, b) => a - b)
  return Math.round((sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0) * 10) / 10
}
const spread = (values: readonly number[]) => ({ p50: quantile(values, 0.5), p95: quantile(values, 0.95) })

function probe(): void {
  type Fiber = { child: Fiber | null; sibling: Fiber | null; alternate: Fiber | null; flags: number; tag: number; type: unknown }
  const seen = { firstRow: 0, draws: 0, commits: 0, byName: {} as Record<string, number>, long: 0, clicked: 0, shown: 0, token: "" }
  Reflect.set(window, "__scale", seen)
  const nameOf = (type: unknown): string => {
    const t = type as { name?: string; type?: { name?: string } } | null
    return t?.name || t?.type?.name || "?"
  }
  const walk = (fiber: Fiber): void => {
    for (let c = fiber.child; c; c = c.sibling) {
      if (c.flags & 1 && [0, 1, 11, 14, 15].includes(c.tag)) {
        seen.draws++
        const name = nameOf(c.type)
        seen.byName[name] = (seen.byName[name] ?? 0) + 1
      }
      if (!c.alternate || c.child !== c.alternate.child) walk(c)
    }
  }
  Reflect.set(window, "__REACT_DEVTOOLS_GLOBAL_HOOK__", {
    supportsFiber: true,
    renderers: new Map(),
    inject: () => 1,
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
    checkDCE() {},
    onCommitFiberRoot: (_: unknown, root: { current: Fiber }) => {
      seen.commits++
      walk(root.current)
    },
  })
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) seen.long += entry.duration
  }).observe({ type: "longtask", buffered: true })
  const look = () => {
    if (!seen.firstRow && document.querySelector('[data-rail-body] [data-row^="01MA"]')) seen.firstRow = performance.now()
    if (seen.token && !seen.shown && document.querySelector('[data-tp-region="workspace"]')) {
      const entries = document.querySelectorAll('[data-tp-region="workspace"] [data-tp-part="entry"]')
      if (entries.length && [...entries].some((e) => e.textContent?.includes(`${seen.token.slice(-4)}:`))) {
        seen.shown = performance.now()
      }
    }
    requestAnimationFrame(look)
  }
  requestAnimationFrame(look)
}

interface Seen {
  firstRow: number
  draws: number
  commits: number
  byName: Record<string, number>
  long: number
}
const read = (page: Page): Promise<Seen> => page.evaluate(() => structuredClone(Reflect.get(window, "__scale")))

interface Wire {
  requests: number
  js: number
  css: number
  font: number
  other: number
  wsIn: number
  frames: Map<string, { n: number; bytes: number }>
}

async function watchWire(page: Page): Promise<Wire> {
  const wire: Wire = { requests: 0, js: 0, css: 0, font: 0, other: 0, wsIn: 0, frames: new Map() }
  const cdp = await page.context().newCDPSession(page)
  await cdp.send("Network.enable")
  const kinds = new Map<string, "js" | "css" | "font" | "other">()
  cdp.on("Network.responseReceived", (e) => {
    const path = new URL(e.response.url).pathname
    kinds.set(e.requestId, path.endsWith(".js") ? "js" : path.endsWith(".css") ? "css" : /woff2?$/.test(path) ? "font" : "other")
    wire.requests++
  })
  cdp.on("Network.loadingFinished", (e) => {
    wire[kinds.get(e.requestId) ?? "other"] += e.encodedDataLength
  })
  const ops = new Map<number, string>()
  page.on("websocket", (ws) => {
    ws.on("framesent", ({ payload }) => {
      const frame = JSON.parse(String(payload)) as { id: number; op: string }
      ops.set(frame.id, frame.op)
    })
    ws.on("framereceived", ({ payload }) => {
      const text = String(payload)
      const piece = /^~(\d+) /.exec(text)
      const frame = (piece ? { id: Number(piece[1]) } : JSON.parse(text)) as { id?: number; event?: string }
      const name = frame.event ? `push:${frame.event}` : (ops.get(frame.id ?? -1) ?? "?")
      const at = wire.frames.get(name) ?? { n: 0, bytes: 0 }
      wire.frames.set(name, { n: at.n + 1, bytes: at.bytes + text.length })
      wire.wsIn += text.length
    })
  })
  return wire
}
const framesOf = (wire: Wire) =>
  Object.fromEntries([...wire.frames].sort((a, b) => b[1].bytes - a[1].bytes).slice(0, 14))

async function open(browser: Browser, view: keyof typeof VIEWS, chat: readonly string[]): Promise<BrowserContext> {
  const { width, height } = VIEWS[view]
  const ctx = await browser.newContext({
    viewport: { width, height },
    ...(view === "phone" ? { hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : {}),
  })
  await ctx.addInitScript(probe)
  await ctx.addInitScript((ids) => {
    localStorage.setItem("rove.web.chatModeTasks", JSON.stringify(ids))
    localStorage.setItem("rove.web.phoneView", JSON.stringify(Object.fromEntries(ids.map((id) => [`${id}::tab-1`, "chat"]))))
  }, chat)
  return ctx
}

async function throttled(page: Page, view: keyof typeof VIEWS): Promise<void> {
  const cdp = await page.context().newCDPSession(page)
  if (VIEWS[view].cpu > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: VIEWS[view].cpu })
}

const sessions = new WeakMap<Page, Promise<CDPSession>>()
const metricsOf = async (page: Page): Promise<Record<string, number>> => {
  let cdp = sessions.get(page)
  if (!cdp) {
    cdp = page.context().newCDPSession(page).then(async (it) => {
      await it.send("Performance.enable")
      return it
    })
    sessions.set(page, cdp)
  }
  const { metrics } = await (await cdp).send("Performance.getMetrics")
  return Object.fromEntries(metrics.map((m) => [m.name, m.value]))
}
const cpuOf = async (page: Page): Promise<number> => ((await metricsOf(page)).TaskDuration ?? 0) * 1000

const framesSince = (wire: Wire, from: ReadonlyMap<string, { n: number; bytes: number }>) =>
  Object.fromEntries(
    [...wire.frames]
      .map(([name, at]) => {
        const was = from.get(name) ?? { n: 0, bytes: 0 }
        return [name, { n: at.n - was.n, bytes: at.bytes - was.bytes }] as const
      })
      .filter(([, at]) => at.n > 0)
      .sort((a, b) => b[1].bytes - a[1].bytes),
  )

const home = await createScaleHome(SIZE)
const server = Bun.spawn(["bun", "--conditions=browser", "src/cli/rove.ts", "--web", "--port", PORT, "--no-qr"], {
  cwd: join(REPO_ROOT, "packages", "rove"),
  env: home.env,
  stdout: "pipe",
  stderr: Bun.file(join(dirname(OUT), "scale-bridge.log")),
})

const rove = (...args: string[]) => {
  const run = Bun.spawnSync(["bun", "--conditions=browser", "src/cli/rove.ts", "api", ...args], {
    cwd: join(REPO_ROOT, "packages", "rove"),
    env: home.env,
  })
  if (run.exitCode !== 0) throw new Error(`rove api ${args.join(" ")}: ${run.stderr.toString().slice(-400)}`)
}
const report = (taskId: string, kind: string) =>
  rove("engine-report", "--task-id", taskId, "--tab", "tab-1", "--engine", "claude", "--kind", kind)

async function link(): Promise<string> {
  let seen = ""
  for await (const chunk of server.stdout) {
    seen += new TextDecoder().decode(chunk)
    const found = /^open: (\S+)/m.exec(seen)?.[1]
    if (found) return found
  }
  throw new Error(`rove --web exited before printing its link:\n${seen}`)
}

const rowSel = (id: string) => `[data-rail-body] [data-row="${id}"]`

async function switchTo(
  page: Page,
  view: keyof typeof VIEWS,
  id: string,
): Promise<{ ms: number; cpu: number; draws: number }> {
  if (view === "phone" && (await page.evaluate(() => Reflect.get(window, "__scale").shown > 0))) {
    await page.evaluate(() => document.elementFromPoint(24, 30)?.closest("button")?.click())
    await page.waitForTimeout(500)
  }
  const row = page.locator(rowSel(id))
  await row.scrollIntoViewIfNeeded()
  await page.waitForTimeout(150)
  await page.evaluate((token) => {
    const seen = Reflect.get(window, "__scale")
    seen.token = ""
    seen.shown = 0
    addEventListener(
      "click",
      () => {
        seen.clicked = performance.now()
        setTimeout(() => {
          seen.token = token
        }, 0)
      },
      { capture: true, once: true },
    )
  }, id)
  const before = await cpuOf(page)
  const drawn = (await read(page)).draws
  await row.evaluate((el) => (el.closest("button") ?? el.querySelector("button") ?? (el as HTMLElement)).click())
  await page
    .waitForFunction(() => Reflect.get(window, "__scale").shown > 0, undefined, { timeout: 20_000, polling: 50 })
    .catch(async (err) => {
      await page.screenshot({ path: join(dirname(OUT), "scale-stuck.png") })
      throw err
    })
  const ms = await page.evaluate(() => {
    const seen = Reflect.get(window, "__scale")
    return seen.shown - seen.clicked
  })
  await page.waitForTimeout(400)
  return { ms, cpu: (await cpuOf(page)) - before, draws: (await read(page)).draws - drawn }
}

const DIVIDER = '[data-block-divider="row"], .side-panel [data-grip]'

async function dragDivider(page: Page, taskId: string) {
  rove("panel-show", "--task-id", taskId, "--view", "files")
  const line = page.locator(DIVIDER).first()
  await line.waitFor({ timeout: 20_000 })
  await page.waitForTimeout(1500)
  const box = await line.boundingBox()
  if (!box) throw new Error("the divider has no box")
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  const MOVES = 80
  const from = await read(page)
  const cpu = await cpuOf(page)
  await page.mouse.move(x, y)
  await page.mouse.down()
  for (let i = 1; i <= MOVES; i++) {
    await page.mouse.move(x - (i <= MOVES / 2 ? i : MOVES - i) * 4, y)
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(done)))
  }
  await page.mouse.up()
  await page.waitForTimeout(400)
  const to = await read(page)
  const names = Object.entries(to.byName)
    .map(([name, n]) => [name, n - (from.byName[name] ?? 0)] as const)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1])
  return {
    moves: MOVES,
    drawsPer: Math.round(((to.draws - from.draws) / MOVES) * 10) / 10,
    commitsPer: Math.round(((to.commits - from.commits) / MOVES) * 10) / 10,
    cpuPerMs: Math.round((((await cpuOf(page)) - cpu) / MOVES) * 10) / 10,
    railRows: names.filter(([name]) => /Row|Rail/.test(name)).reduce((sum, [, n]) => sum + n, 0),
    names: Object.fromEntries(names.slice(0, 15)),
  }
}

async function scroll(page: Page, selector: string, dy: number, steps: number) {
  return page.evaluate(
    async ([sel, by, count]) => {
      const el = document.querySelector(sel as string)
      let box = el as HTMLElement | null
      while (box && !(box.scrollHeight > box.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(box).overflowY))) {
        box = box.parentElement
      }
      if (!box) return null
      const gaps: number[] = []
      let last = performance.now()
      for (let i = 0; i < (count as number); i++) {
        box.scrollTop += by as number
        await new Promise((done) => requestAnimationFrame(done))
        const now = performance.now()
        gaps.push(now - last)
        last = now
      }
      return { frames: gaps.length, slow: gaps.filter((g) => g > 25).length, max: Math.round(Math.max(...gaps)), nodes: box.querySelectorAll("*").length }
    },
    [selector, dy, steps] as const,
  )
}

const results: Record<string, unknown> = { size: SIZE, runs: RUNS }
const save = () => {
  mkdirSync(dirname(OUT), { recursive: true })
  writeFileSync(OUT, `${JSON.stringify(results, null, 2)}\n`)
}
const browser = await chromium.launch()
try {
  const url = await link()
  const targets = [...home.big, ...home.live.slice(20, 20 + Math.max(5, RUNS))]
  for (const id of targets) rove("tab-revive", "--task-id", id, "--tab", "tab-1")
  for (const view of (["desktop", "phone"] as const).filter((v) => arg("views", "desktop,phone").split(",").includes(v))) {
    const first: number[] = []
    const cpu: number[] = []
    const again: number[] = []
    let wire: Wire | null = null
    let atRow: Partial<Wire> = {}
    for (let i = 0; i < RUNS; i++) {
      const ctx = await open(browser, view, home.live)
      const page = await ctx.newPage()
      wire = await watchWire(page)
      await throttled(page, view)
      await cpuOf(page)
      await page.goto(url)
      await page.waitForFunction(() => Reflect.get(window, "__scale").firstRow > 0, undefined, { polling: 20 })
      atRow = { ...wire }
      first.push((await read(page)).firstRow)
      await page.waitForTimeout(5000)
      cpu.push(await cpuOf(page))
      await page.reload()
      await page.waitForFunction(() => Reflect.get(window, "__scale").firstRow > 0, undefined, { polling: 20 })
      again.push((await read(page)).firstRow)
      await ctx.close()
    }
    const pick = (w: Partial<Wire>) => ({ requests: w.requests, js: w.js, css: w.css, font: w.font, other: w.other, wsIn: w.wsIn })
    results[`${view}.cold`] = {
      firstRowMs: spread(first),
      cpuMs5s: spread(cpu),
      reloadFirstRowMs: spread(again),
      untilRow: pick(atRow),
    }

    const ctx = await open(browser, view, home.live)
    const page = await ctx.newPage()
    const live = await watchWire(page)
    await throttled(page, view)
    await page.goto(url)
    await page.waitForFunction(() => Reflect.get(window, "__scale").firstRow > 0)
    await page.waitForTimeout(6000)
    results[`${view}.after6s`] = { ...pick(live), frames: framesOf(live) }
    await page.screenshot({ path: join(dirname(OUT), `scale-${arg("tag", "now")}-${view}-list.png`) })
    {
      const before = { wsIn: live.wsIn, frames: new Map(live.frames) }
      await page.reload()
      await page.waitForFunction(() => Reflect.get(window, "__scale").firstRow > 0)
      await page.waitForTimeout(6000)
      results[`${view}.reload6s`] = { wsIn: live.wsIn - before.wsIn, frames: framesSince(live, before.frames) }
    }

    {
      const cold: { ms: number; cpu: number; draws: number }[] = []
      const warm: { ms: number; cpu: number; draws: number }[] = []
      for (const id of targets) cold.push(await switchTo(page, view, id))
      for (const id of targets) warm.push(await switchTo(page, view, id))
      const facts = (list: typeof cold) => ({
        ms: spread(list.map((x) => x.ms)),
        cpu: spread(list.map((x) => x.cpu)),
        draws: spread(list.map((x) => x.draws)),
      })
      results[`${view}.switch`] = { coldBig: facts(cold.slice(0, 3)), cold: facts(cold.slice(3)), warm: facts(warm) }
      await switchTo(page, view, home.big[0] as string)
      await page.screenshot({ path: join(dirname(OUT), `scale-${arg("tag", "now")}-${view}-chat.png`) })
      results[`${view}.chatScrollUp`] = await scroll(page, '[data-tp-region="workspace"] [data-tp-part="entry"]', -240, 240)
      if (view === "desktop") results[`${view}.divider`] = await dragDivider(page, home.big[0] as string)
    }
    results[`${view}.railScroll`] = await scroll(page, "[data-rail-body] [data-row]", 60, 120)

    const quiet = home.live[40] as string
    await page.waitForTimeout(1500)
    const bytesBefore = live.wsIn
    const framesBefore = new Map(live.frames)
    const drawsBefore = await read(page)
    const cpuBefore = await cpuOf(page)
    const N = 6
    for (let i = 0; i < N; i++) {
      report(quiet, i % 2 ? "turn-complete" : "turn-start")
      await page.waitForTimeout(700)
    }
    const after = await read(page)
    const names = Object.entries(after.byName)
      .map(([name, n]) => [name, n - (drawsBefore.byName[name] ?? 0)] as const)
      .filter(([, n]) => n > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 25)
    results[`${view}.push`] = {
      reports: N,
      drawsPer: Math.round((after.draws - drawsBefore.draws) / N),
      commitsPer: Math.round(((after.commits - drawsBefore.commits) / N) * 10) / 10,
      cpuPerMs: Math.round((((await cpuOf(page)) - cpuBefore) / N) * 10) / 10,
      wsBytesPer: Math.round((live.wsIn - bytesBefore) / N),
      names: Object.fromEntries(names),
      frames: framesSince(live, framesBefore),
    }

    if (view === "desktop") {
      const chat = home.big[0] as string
      await page.waitForTimeout(800)
      const from = await read(page)
      const cpuFrom = await cpuOf(page)
      const wsFrom = live.wsIn
      for (let i = 0; i < 6; i++) {
        appendFileSync(home.transcriptOf(chat), home.line(chat, 900_000 + i, `Answer live ${i}`))
        await page.waitForTimeout(600)
      }
      const to = await read(page)
      results[`${view}.reply`] = {
        drawsPer: Math.round((to.draws - from.draws) / 6),
        cpuPerMs: Math.round((((await cpuOf(page)) - cpuFrom) / 6) * 10) / 10,
        wsBytesPer: Math.round((live.wsIn - wsFrom) / 6),
      }
    }
    const idleFrom = { frames: new Map(live.frames), bytes: live.wsIn, cpu: await cpuOf(page), draws: (await read(page)).draws }
    const idleMetrics = await metricsOf(page)
    const per5s: number[] = []
    for (let i = 0, was = idleFrom.cpu; i < 6; i++) {
      await page.waitForTimeout(5000)
      const now = await cpuOf(page)
      per5s.push(Math.round(now - was))
      was = now
    }
    const idleEnd = await metricsOf(page)
    const spent = (name: string) => (idleEnd[name] ?? 0) - (idleMetrics[name] ?? 0)
    results[`${view}.idle30s`] = {
      wsBytes: live.wsIn - idleFrom.bytes,
      cpuMs: Math.round((await cpuOf(page)) - idleFrom.cpu),
      per5s,
      scriptMs: Math.round(spent("ScriptDuration") * 1000),
      styleMs: Math.round(spent("RecalcStyleDuration") * 1000),
      layoutMs: Math.round(spent("LayoutDuration") * 1000),
      styles: spent("RecalcStyleCount"),
      layouts: spent("LayoutCount"),
      draws: (await read(page)).draws - idleFrom.draws,
      frames: framesSince(live, idleFrom.frames),
    }
    await ctx.close()
    save()
  }
} finally {
  await browser.close()
  server.kill()
  await server.exited
  home.close()
}
console.log(JSON.stringify(results, null, 2))
