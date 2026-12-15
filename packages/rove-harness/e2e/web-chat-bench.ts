import { mkdirSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { parseArgs } from "node:util"
import { type Page, chromium, devices } from "@playwright/test"

const { values: arg } = parseArgs({
  options: {
    url: { type: "string" },
    long: { type: "string", default: "role=button[name=/Yuzu/]" },
    other: { type: "string", default: "role=button[name=/Alfred/]" },
    turn: { type: "string", default: "Turn (\\d+)" },
    turns: { type: "string", default: "30" },
    drafts: { type: "string", default: "B-MOMO/tab-1,B-ALFRED/tab-1" },
    lag: { type: "string", default: "150" },
    runs: { type: "string", default: "3" },
    width: { type: "string", default: "1440" },
    out: { type: "string", default: resolve(import.meta.dirname, "../.scratch/chat-bench") },
  },
})
const lag = Number(arg.lag)
const turns = Number(arg.turns)
const phone = arg.width === "390"
const SETTLE_MS = 4500 + lag * 10

const WEB = resolve(import.meta.dirname, "../../rove-web")
const server = arg.url ? null : Bun.spawn(["bunx", "vite", "dev"], { cwd: WEB, stdout: "pipe", stderr: "ignore" })
let url = arg.url ?? ""
if (server) {
  const decoder = new TextDecoder()
  let seen = ""
  for await (const chunk of server.stdout) {
    seen += decoder.decode(chunk).replace(/\x1b\[[0-9;]*m/g, "")
    const origin = /Local:\s+(http:\/\/\S+?)\/?\s/.exec(seen)?.[1]
    if (origin) url = `${origin}/demo.html?bots&long&lag=${lag}`
    if (url) break
  }
  if (!url) throw new Error(`vite did not start:\n${seen}`)
}

type Row = { t: number; mark?: string; n?: number; hi?: number; ok?: boolean; bottom?: number; seen?: boolean }

function record({ drafts, turn }: { drafts: string[]; turn: string }): void {
  sessionStorage.setItem("rove.web.drafts", JSON.stringify(Object.fromEntries(drafts.map((key) => [key, "x"]))))
  const out: Row[] = []
  Reflect.set(window, "__bench", out)
  const shown = (el: Element) => (el as HTMLElement).offsetParent !== null
  let prev = ""
  Reflect.set(window, "__mark", (mark: string) => out.push({ t: performance.now(), mark }))
  const sample = () => {
    const chat = [...document.querySelectorAll('[data-tp-part="transcript"]')].find(shown)
    const rows = chat ? [...chat.querySelectorAll('[data-tp-part="entry"]')] : []
    const last = rows.at(-1)
    if (!last) {
      prev = ""
      return
    }
    const box = last.getBoundingClientRect()
    const send = [...document.querySelectorAll("button")].find((b) =>
      /send|queue/i.test(b.getAttribute("aria-label") ?? ""),
    )
    const row = {
      n: rows.length,
      hi: Number(new RegExp(turn).exec(last.textContent ?? "")?.[1] ?? -1),
      ok: !!send && !send.disabled,
      bottom: Math.round(box.bottom),
      seen: box.bottom > 0 && box.bottom <= innerHeight + 1,
    }
    const now = JSON.stringify(row)
    if (now !== prev) out.push({ t: performance.now(), ...row })
    prev = now
  }
  const channel = new MessageChannel()
  channel.port1.onmessage = sample
  const frame = () => {
    channel.port2.postMessage(0)
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}

function measure(all: Row[], mark: string | null, want: number) {
  const at = mark ? all.findLastIndex((r) => r.mark === mark) : -1
  const t0 = mark ? (all[at]?.t ?? 0) : 0
  const end = all.findIndex((r, i) => i > at && !!r.mark)
  const span = all.slice(at + 1, end < 0 ? undefined : end).filter((r) => !r.mark)
  const rows = span.filter((r, i) => i === span.length - 1 || (span[i + 1]?.t ?? 0) - r.t >= 20)
  const last = rows.at(-1)
  let settled: Row | undefined
  for (const r of rows.toReversed()) {
    if (r.hi !== want || !r.seen || Math.abs((r.bottom ?? 0) - (last?.bottom ?? 0)) > 1) break
    settled = r
  }
  let back = 0
  let moved = 0
  for (let i = 1; i < rows.length; i++) {
    const [a, b] = [rows[i - 1] as Row, rows[i] as Row]
    if (a.hi !== b.hi) continue
    if ((b.n ?? 0) < (a.n ?? 0)) back++
    moved = Math.max(moved, Math.abs((b.bottom ?? 0) - (a.bottom ?? 0)))
  }
  const ms = (r?: Row) => (r ? Math.round(r.t - t0) : null)
  const counts = rows.map((r) => r.n).filter((n, i, list) => n !== list[i - 1])
  return {
    first: ms(rows[0]),
    latest: ms(settled),
    sendable: ms(rows.find((r) => r.ok)),
    back,
    moved,
    counts: counts.join(">"),
    right: last?.hi === want,
  }
}

const samples = (page: Page) => page.evaluate(() => Reflect.get(window, "__bench") as Row[])
const mark = (page: Page, name: string) => page.evaluate((m) => Reflect.get(window, "__mark")(m), name)
async function dismiss(page: Page): Promise<void> {
  for (let i = 0; i < 3 && (await page.getByRole("dialog").count()); i++)
    await page.getByRole("dialog").first().getByRole("button").last().click()
}
async function press(page: Page, row: string, name: string): Promise<void> {
  const target = page.locator(row).filter({ visible: true }).first()
  if (phone && !(await target.count())) {
    await page.evaluate(() => (document.elementFromPoint(30, 45)?.closest("button") as HTMLElement | null)?.click())
    await target.waitFor()
  }
  await mark(page, name)
  await target.click()
  await page.waitForTimeout(SETTLE_MS)
}

async function scrollBack(page: Page) {
  const rows = page.locator('[data-tp-part="transcript"] [data-tp-part="entry"]').filter({ visible: true })
  const thread = page.locator('[data-tp-part="transcript-thread"]').filter({ visible: true })
  const began = Date.now()
  let pages = 0
  let moved = 0
  for (;;) {
    const had = await rows.count()
    const anchor = await rows.first().elementHandle()
    await thread.evaluate((el) => el.scrollTo(0, 0))
    const top = await anchor?.evaluate((el) => el.getBoundingClientRect().top)
    const grew = await page
      .waitForFunction(
        (n) =>
          [...document.querySelectorAll('[data-tp-part="entry"]')].filter((el) => (el as HTMLElement).offsetParent)
            .length > n,
        had,
        { timeout: 2500 + lag * 6 },
      )
      .then(
        () => true,
        () => false,
      )
    if (!grew) break
    pages++
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
    const now = await anchor?.evaluate((el) => (el.isConnected ? el.getBoundingClientRect().top : null))
    if (typeof now === "number" && typeof top === "number") moved = Math.max(moved, Math.abs(now - top))
  }
  const said = await page
    .locator('[data-tp-part="transcript"]')
    .filter({ visible: true })
    .evaluate(
      (el, source) => [...(el.textContent ?? "").matchAll(new RegExp(source, "g"))].map((m) => Number(m[1])),
      arg.turn as string,
    )
  const every = Array.from({ length: turns }, (_, i) => i + 1).every((turn) => said.includes(turn))
  return { pages, ms: Date.now() - began, moved: Math.round(moved), rows: await rows.count(), every }
}

const browser = await chromium.launch()
const results: Record<string, ReturnType<typeof measure>[]> = {}
const add = (name: string, m: ReturnType<typeof measure>) => (results[name] ??= []).push(m)
let scroll: unknown = null
try {
  for (let run = 0; run < Number(arg.runs); run++) {
    const ctx = await browser.newContext(
      phone ? { ...devices["iPhone 14"] } : { viewport: { width: 1440, height: 900 } },
    )
    const page = await ctx.newPage()
    page.setDefaultTimeout(20_000)
    if (arg.url && lag)
      await page.routeWebSocket(/\/ws/, (ws) => {
        const upstream = ws.connectToServer()
        ws.onMessage((m) => setTimeout(() => upstream.send(m), lag))
        upstream.onMessage((m) => setTimeout(() => ws.send(m), lag))
      })
    await page.addInitScript(record, { drafts: (arg.drafts as string).split(","), turn: arg.turn as string })
    await page.goto(url)
    await page
      .locator(arg.long as string)
      .first()
      .waitFor()
    await page.waitForTimeout(1200 + lag * 4)
    await dismiss(page)
    await press(page, arg.long as string, "first")
    await press(page, arg.other as string, "away")
    await press(page, arg.long as string, "back")
    let all = await samples(page)
    add("first open", measure(all, "first", turns))
    add("leave and return", measure(all, "back", turns))
    if (!phone) {
      await mark(page, "rapid")
      for (const row of [arg.other, arg.long, arg.other, arg.long, arg.other, arg.long]) {
        await page
          .locator(row as string)
          .first()
          .click()
        await page.waitForTimeout(90)
      }
      await page.waitForTimeout(SETTLE_MS)
      add("rapid switching", measure(await samples(page), "rapid", turns))
    }
    await page.reload()
    if (phone) {
      const listed = page
        .locator(arg.long as string)
        .filter({ visible: true })
        .first()
      const chat = page.locator('[data-tp-part="transcript"] [data-tp-part="entry"]').filter({ visible: true }).first()
      await listed.or(chat).first().waitFor()
      const stayed = !(await listed.count())
      if (stayed) {
        await page.waitForTimeout(SETTLE_MS + 1500)
        add("reload, stays in the chat", measure(await samples(page), null, turns))
      }
      await dismiss(page)
      await press(page, arg.long as string, "reopen")
      add(stayed ? "back to the list, then open" : "reload, then open", measure(await samples(page), "reopen", turns))
    } else {
      await page.waitForTimeout(SETTLE_MS + 1500)
      add("reload", measure(await samples(page), null, turns))
      await dismiss(page)
    }
    if (run === 0) {
      const back = await scrollBack(page)
      await press(page, arg.other as string, "away2")
      await press(page, arg.long as string, "after")
      all = await samples(page)
      scroll = { ...back, keptOnReturn: measure(all, "after", turns).counts }
    }
    await ctx.close()
  }
} finally {
  await browser.close()
  server?.kill()
}

const median = (list: (number | null)[]) => {
  const sorted = list.filter((x): x is number => x !== null).sort((a, b) => a - b)
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : null
}
const table = Object.entries(results).map(([step, runs]) => ({
  step,
  "first row ms": median(runs.map((m) => m.first)),
  "newest in place ms": median(runs.map((m) => m.latest)),
  "can send ms": median(runs.map((m) => m.sendable)),
  "went back": Math.max(...runs.map((m) => m.back)),
  "moved px": Math.max(...runs.map((m) => m.moved)),
  "right chat": runs.every((m) => m.right),
  "row counts": [...new Set(runs.map((m) => m.counts))].join(" | "),
}))
console.table(table)
console.log("scrolled to the start:", JSON.stringify(scroll))
mkdirSync(arg.out as string, { recursive: true })
const file = resolve(arg.out as string, `${arg.width}-lag${lag}.json`)
writeFileSync(file, JSON.stringify({ url: arg.url ?? "demo", width: arg.width, lag, table, scroll, results }, null, 1))
console.log(file)
