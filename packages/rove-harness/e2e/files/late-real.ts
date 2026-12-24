import { type Socket, connect, createServer } from "node:net"
import { PHONE, type Target, WIDE, holds, openEditor, openSession, until, utf8 } from "./edge-page.ts"
import type { Browser, Page } from "@playwright/test"
import type { Scene } from "./edges.ts"
import { onPhone, toFile } from "./late-code.ts"

type How = "404" | "cut"
async function through(to: number, how: "404" | "cut", target: string, note: (s: string) => void, bad: (n: number) => boolean = (n) => n === 1, held: () => Promise<unknown> = async () => {}, delay = 0) {
  let n = 0
  const server = createServer((from: Socket) => {
    const up = connect(to, "127.0.0.1")
    for (const [a, b] of [[from, up], [up, from]] as const) {
      a.on("error", () => b.destroy())
      a.on("close", () => b.destroy())
    }
    up.pipe(from)
    from.on("data", async (data) => {
      if (delay) await Bun.sleep(delay)
      if (!String(data).startsWith(`GET /assets/${target}-`)) return void up.write(data)
      note(`server: asked for the file, ${bad(++n) ? how : "sent"}`)
      if (!bad(n)) return void up.write(data)
      await held()
      if (how === "cut") return void from.destroy()
      from.write("HTTP/1.1 404 Not Found\r\nContent-Type: text/plain\r\nCache-Control: no-store\r\nContent-Length: 10\r\n\r\nnot found\n")
    })
  })
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done))
  return { port: (server.address() as { port: number }).port, stop: () => server.close() }
}

const more = (page: Page) => page.locator("[data-nav='browser-menu']").filter({ visible: true }).first()
const item = (page: Page) => page.getByRole("menuitem", { name: /^Close/ }).first()
const reload = (page: Page) => page.getByRole("button", { name: "Reload", exact: true }).filter({ visible: true }).first()
const works = async (page: Page, at: Target) => {
  await toFile(page, at)
  await more(page).click()
  return until(() => item(page).isVisible(), 4000)
}
const log = () => {
  const t0 = performance.now()
  const lines: string[] = []
  return { lines, note: (s: string) => void lines.push(`   ${String(Math.round(performance.now() - t0)).padStart(6)} ${s}`) }
}
const via = (at: Target, port: number): Target => {
  const url = new URL(at.url)
  url.port = String(port)
  return { ...at, url: url.href }
}
const portOf = (at: Target) => Number(new URL(at.url).port)

const once = (how: How, target: string, i: number): Scene => [`real once ${how} ${target} ${i}`, async ({ browser, at, check }, file) => {
  await file("why.txt", "one")
  const { lines, note } = log()
  const proxy = await through(portOf(at), how, target, note)
  const there = via(at, proxy.port)
  const page = await (await browser.newContext(PHONE)).newPage()
  page.on("domcontentloaded", () => note("page loaded anew"))
  await onPhone(page, there, "why.txt").catch(() => note("not open in time"))
  await Bun.sleep(4000)
  const stuck = await reload(page).isVisible()
  const ok = !stuck && (await works(page, there).catch(() => false))
  const asked = lines.filter((l) => l.includes("server:")).length
  console.log(`-- once ${how} ${target} ${i}: ${ok ? "by itself" : stuck ? "ERROR PAGE" : "BROKEN"}, asked ${asked}\n${lines.join("\n")}`)
  check(`once ${how} ${target} ${i}: comes back by itself`, ok && asked >= 2, asked)
  proxy.stop()
}]

const forever = (how: How, target: string, i: number): Scene => [`real forever ${how} ${target} ${i}`, async ({ browser, at, check }, file) => {
  await file("why.txt", "one")
  const { lines, note } = log()
  let bad = true
  let loads = 0
  const proxy = await through(portOf(at), how, target, note, () => bad)
  const there = via(at, proxy.port)
  const page = await (await browser.newContext(PHONE)).newPage()
  page.on("domcontentloaded", () => note(`page load ${++loads}`))
  await onPhone(page, there, "why.txt").catch(() => note("not open in time"))
  const stopped = await until(() => reload(page).isVisible(), 20_000)
  const before = loads
  await Bun.sleep(25_000)
  check(`forever ${how} ${target} ${i}: stops at the error page`, stopped && loads === before && loads <= 2 && (await reload(page).isVisible()), { stopped, before, loads })
  bad = false
  note("server is well, press Reload once")
  await reload(page).click().catch(() => note("no Reload button"))
  await Bun.sleep(4000)
  const ok = !(await reload(page).isVisible()) && (await works(page, there).catch(() => false))
  console.log(`-- forever ${how} ${target} ${i}: ${loads} loads, one press: ${ok ? "works" : "BROKEN"}\n${lines.join("\n")}`)
  check(`forever ${how} ${target} ${i}: one press of Reload opens it`, ok)
  proxy.stop()
}]

const text = (how: How, i: number, phone: boolean, slow = false): Scene => [`real text ${how} ${phone} ${slow} ${i}`, async ({ browser, at, check }, file) => {
  const name = `text ${how} ${slow ? "after 12 s " : ""}${phone ? "phone" : "desktop"} ${i}`
  const path = await file(`text-${how}-${phone}-${slow}-${i}.txt`, "one")
  const { lines, note } = log()
  let fail = () => {}
  const gate = new Promise<void>((done) => { fail = done })
  const proxy = await through(portOf(at), how, "lazy-settings", note, undefined, () => (slow ? Bun.sleep(12_000) : gate))
  const there = via(at, proxy.port)
  const { page, type, cut, shows } = await openEditor(await browser.newContext(phone ? PHONE : WIDE), there, path)
  check(`${name}: the file is on its way`, await until(() => lines.some((l) => l.includes("server:"))))
  await cut(true)
  await type(" two")
  const anew = page.waitForEvent("domcontentloaded")
  fail()
  await anew
  check(`${name}: not saved before the reload`, (await utf8(path)) === "one")
  await cut(false)
  await openSession(page, at.task, page.locator("[data-text-editor]").filter({ visible: true }).first())
  check(`${name}: text is there after the reload`, await shows("one two"))
  check(`${name}: and saved`, await holds(path, "one two"))
  proxy.stop()
}]

const loop = (how: How, target: string, i: number): Scene => [`real loop ${how} ${target} ${i}`, async ({ browser, at, check }, file) => {
  await file("why.txt", "one")
  const { lines, note } = log()
  let bad = true
  let loads = 0
  const proxy = await through(portOf(at), how, target, note, () => bad, () => Bun.sleep(12_000))
  const there = via(at, proxy.port)
  const page = await (await browser.newContext(PHONE)).newPage()
  page.on("domcontentloaded", () => note(`page load ${++loads}`))
  await onPhone(page, there, "why.txt").catch(() => note("not open in time"))
  await Bun.sleep(60_000)
  const shown = await reload(page).isVisible()
  console.log(`-- loop ${how} ${target} ${i}: ${loads} loads in over a minute, error page ${shown}\n${lines.join("\n")}`)
  check(`loop ${how} ${target} ${i}: an answer that fails after 12 s reloads the page once`, loads === 2, loads)
  bad = false
  if (shown) await reload(page).click()
  await Bun.sleep(4000)
  check(`loop ${how} ${target} ${i}: works once the server is well`, await works(page, there).catch(() => false))
  proxy.stop()
}]

const first = (how: How, target: string, i: number): Scene => [`real first ${how} ${target} ${i}`, async ({ browser, at }, file) => {
  await file("why.txt", "one")
  const { lines, note } = log()
  const proxy = await through(portOf(at), how, target, note)
  const page = await (await browser.newContext(WIDE)).newPage()
  const row = page.locator(`[data-row='${at.task}']`).filter({ visible: true }).first()
  const seen: boolean[] = []
  await page.goto(via(at, proxy.port).url).catch(() => {})
  seen.push(await until(() => row.isVisible(), 6_000))
  for (let n = 0; n < 3 && !seen.at(-1); n++) {
    note("reload in the browser")
    await page.reload().catch(() => {})
    seen.push(await until(() => row.isVisible(), 6_000))
  }
  console.log(`-- first ${how} ${target} ${i}: opens at each load: ${seen.join(" ")}\n${lines.join("\n")}`)
  proxy.stop()
}]

const OPENS = {
  editor: async (browser: Browser, at: Target, path: string) => void (await openEditor(await browser.newContext(WIDE), at, path)),
  more: async (browser: Browser, at: Target) => {
    const page = await (await browser.newContext(PHONE)).newPage()
    await onPhone(page, at, "why.txt")
    await more(page).click()
    await item(page).waitFor()
  },
  terminal: async (browser: Browser, at: Target) => {
    const page = await (await browser.newContext(WIDE)).newPage()
    await page.goto(at.url)
    await page.locator(`[data-rail-body] [data-row='${at.task}']`).filter({ visible: true }).first().click()
    await page.locator("[data-term-ready='1']").first().waitFor({ state: "attached" })
  },
  settings: async (browser: Browser, at: Target) => {
    const page = await (await browser.newContext(WIDE)).newPage()
    await page.goto(at.url)
    await page.getByRole("button", { name: "Settings", exact: true }).filter({ visible: true }).first().click()
    await page.locator("[data-settings-search]").filter({ visible: true }).first().waitFor()
  },
} as const

const speed = (what: keyof typeof OPENS): Scene => [`real speed ${what}`, async ({ browser, at, check }, file) => {
  const path = await file("why.txt", "one")
  const proxy = await through(portOf(at), "404", "none", () => {}, () => false, undefined, 150)
  const took: number[] = []
  for (let i = 0; i < 10; i++) {
    const t0 = performance.now()
    await OPENS[what](browser, via(at, proxy.port), path)
    took.push(Math.round(performance.now() - t0))
  }
  const sorted = [...took].sort((a, b) => a - b)
  console.log(`-- speed ${what}: median ${((sorted[4] as number) + (sorted[5] as number)) / 2} ms of ${took.join(" ")}`)
  check(`speed ${what} measured`, took.length === 10)
  proxy.stop()
}]

const HOW = ["404", "cut"] as const
const N = (n: number) => Array.from({ length: n }, (_, i) => i + 1)
export const REAL: readonly Scene[] = [
  ...N(10).flatMap((i) => HOW.flatMap((how) => ["lazy-panels", "page-view", "live-reload"].map((target) => once(how, target, i)))),
  ...N(3).flatMap((i) => HOW.flatMap((how) => ["lazy-panels", "live-reload"].map((target) => forever(how, target, i)))),
  ...N(3).flatMap((i) => HOW.flatMap((how) => [text(how, i, false), text(how, i, true)])),
  ...HOW.flatMap((how) => [text(how, 1, false, true), text(how, 1, true, true)]),
  ...HOW.flatMap((how) => ["lazy-panels", "page-view"].map((target) => loop(how, target, 1))),
  ...N(3).flatMap((i) => HOW.flatMap((how) => ["index", "vendor", "shared", "rolldown-runtime"].map((target) => first(how, target, i)))),
  ...(Object.keys(OPENS) as (keyof typeof OPENS)[]).map(speed),
]
