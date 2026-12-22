import { resolve } from "node:path"
import { type Page, chromium } from "@playwright/test"

const WEB = resolve(import.meta.dirname, "../../rove-web")
const BOT = "B-MOMO"
const OTHER_BOT = "B-ALFRED"
const SESSION = "T-WORK"
const UNTOUCHED = "T-IDLE"
const WIDE = { width: 1600, height: 900 }

const server = Bun.spawn(["bunx", "vite", "dev"], { cwd: WEB, stdout: "pipe", stderr: "ignore" })
const decoder = new TextDecoder()
let origin = ""
let seen = ""
for await (const chunk of server.stdout) {
  seen += Bun.stripANSI(decoder.decode(chunk))
  origin = /Local:\s+(http:\/\/\S+?)\/?\s/.exec(seen)?.[1] ?? ""
  if (origin) break
}
if (!origin) throw new Error(`vite did not start:\n${seen}`)

const failures: string[] = []
const expect = (what: string, got: number, want: number) => {
  const ok = Math.abs(got - want) <= 1
  console.log(`${ok ? "✓" : "✗"} ${what}: ${got}px${ok ? "" : ` (want ${want})`}`)
  if (!ok) failures.push(what)
}
const check = (what: string, ok: boolean, detail: unknown = "") => {
  console.log(`${ok ? "✓" : "✗"} ${what}${ok ? "" : ` ${JSON.stringify(detail)}`}`)
  if (!ok) failures.push(what)
}

const panel = (page: Page) => page.locator("aside[data-tp-region='panel']")
const grip = (page: Page) => panel(page).locator(":scope > [data-grip]")
const row = (page: Page, id: string) => page.locator(`[data-rail-body] [data-row='${id}']`)

async function settled(page: Page): Promise<number> {
  let last = -1
  for (let same = 0; same < 5; ) {
    const width = await panel(page).evaluate((el) => Math.round(el.getBoundingClientRect().width))
    same = width === last ? same + 1 : 0
    last = width
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(done)))
  }
  return last
}
async function open(page: Page, id: string): Promise<number> {
  await row(page, id).click()
  await panel(page).waitFor()
  return settled(page)
}
async function reload(page: Page): Promise<number> {
  await page.reload()
  await panel(page).waitFor()
  return settled(page)
}
async function pull(page: Page, dx: number, end: "drop" | "cancel" = "drop"): Promise<number> {
  const box = await grip(page).boundingBox()
  if (!box) throw new Error("no grip")
  const x = box.x + box.width / 2
  await page.mouse.move(x, 450)
  await page.mouse.down()
  await page.mouse.move(x + dx, 450, { steps: 20 })
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  if (end === "cancel") await page.keyboard.press("Escape")
  await page.mouse.up()
  return settled(page)
}
async function start(page: Page): Promise<void> {
  page.setDefaultTimeout(10_000)
  await page.goto(`${origin}/demo.html?bots`)
  await row(page, "B-W4").waitFor()
}
async function withBrowser(page: Page, id: string): Promise<number> {
  await row(page, id).click()
  const button = page.locator("button[aria-label='Browser'][aria-pressed]")
  if ((await button.getAttribute("aria-pressed")) !== "true") await button.click()
  return settled(page)
}

const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: WIDE })
  await start(page)

  const botDefault = await withBrowser(page, BOT)
  const sessionDefault = await withBrowser(page, SESSION)
  const untouched = await withBrowser(page, UNTOUCHED)
  console.log(`  defaults: bot ${botDefault}px, session ${sessionDefault}px, untouched ${untouched}px`)

  await open(page, BOT)
  const botWidth = await pull(page, botDefault - 700)
  expect("bot A dragged", botWidth, 700)
  expect("session B before its own drag", await open(page, SESSION), sessionDefault)
  const sessionWidth = await pull(page, sessionDefault - 360)
  expect("session B dragged", sessionWidth, 360)
  expect("back on bot A", await open(page, BOT), 700)
  expect("back on session B", await open(page, SESSION), 360)
  expect("untouched C", await open(page, UNTOUCHED), untouched)
  expect("untouched C reloaded", await reload(page), untouched)
  await open(page, BOT)
  expect("bot A reloaded", await reload(page), 700)
  if (process.env.ROVE_PANEL_WIDTH_SHOT) {
    await page.waitForTimeout(800)
    await page.screenshot({ path: process.env.ROVE_PANEL_WIDTH_SHOT })
  }
  await open(page, SESSION)
  expect("session B reloaded", await reload(page), 360)

  await page.evaluate(() => {
    const log: { fresh: boolean; width: number }[] = []
    Reflect.set(window, "__widths", log)
    let last: Element | null = document.querySelector("aside[data-tp-region='panel']")
    const step = () => {
      const now = document.querySelector("aside[data-tp-region='panel']")
      if (now) log.push({ fresh: now !== last, width: Math.round(now.getBoundingClientRect().width) })
      last = now ?? last
      requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  })
  await open(page, BOT)
  const frames = await page.evaluate(() => Reflect.get(window, "__widths") as { fresh: boolean; width: number }[])
  const first = frames.findIndex((frame) => frame.fresh)
  check(
    "no frame of A at B's width",
    first >= 0 && frames.slice(first).every((f) => f.width === 700),
    frames.slice(-20),
  )

  await page.setViewportSize({ width: 1000, height: 900 })
  const squeezed = await settled(page)
  check("a narrow window draws A narrower", squeezed < 700, squeezed)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(300)
  await page.setViewportSize(WIDE)
  await panel(page).waitFor()
  expect("wide again", await settled(page), 700)
  await page.setViewportSize({ width: 1000, height: 900 })
  await reload(page)
  await page.setViewportSize(WIDE)
  expect("reloaded while narrow, then wide", await settled(page), 700)
  expect("reloaded wide", await reload(page), 700)

  expect("a cancelled drag", await pull(page, 200, "cancel"), 700)
  expect("a cancelled drag, reloaded", await reload(page), 700)
  await grip(page).focus()
  await page.keyboard.press("ArrowLeft")
  expect("arrow key", await settled(page), 716)
  expect("arrow key, reloaded", await reload(page), 716)

  const box = await grip(page).boundingBox()
  await page.mouse.move((box?.x ?? 0) + 2, 450)
  await page.mouse.down()
  await page.mouse.move((box?.x ?? 0) - 150, 450, { steps: 5 })
  await row(page, SESSION).evaluate((el) => (el as HTMLElement).click())
  expect("session B opened while A is being dragged", await settled(page), 360)
  check("leaving A ends its drag", (await page.locator(".app.is-dragging, aside.is-resizing").count()) === 0)
  await page.mouse.up()
  expect("back on A after the unfinished drag", await open(page, BOT), 716)

  await page.locator("button[aria-label='Browser'][aria-pressed]").click()
  await page.locator("button[aria-label='Browser'][aria-pressed]").click()
  expect("Browser closed and opened again", await settled(page), 716)

  await page.evaluate(() => {
    const real = Storage.prototype.setItem
    let writes = 0
    Reflect.set(window, "__writes", () => writes)
    Storage.prototype.setItem = function (key, value) {
      if (key === "rove.web.panels") writes++
      real.call(this, key, value)
    }
  })
  await pull(page, 100)
  const writes = await page.evaluate(() => (Reflect.get(window, "__writes") as () => number)())
  check("a drag writes storage once", writes === 1, writes)

  const errors: string[] = []
  page.on("pageerror", (err) => errors.push(err.message))
  await page.evaluate(() => {
    const real = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === "rove.web.panels") throw new DOMException("full", "QuotaExceededError")
      real.call(this, key, value)
    }
  })
  expect("a drag with storage full", await pull(page, 100), 516)
  check("storage full throws nothing", errors.length === 0, errors)
  check("storage full ends the drag", (await page.locator(".app.is-dragging, aside.is-resizing").count()) === 0)

  await page.reload()
  await panel(page).waitFor()
  await grip(page).dblclick()
  expect("double-click", await settled(page), botDefault)
  expect("double-click, reloaded", await reload(page), botDefault)
  expect("session B kept its own", await open(page, SESSION), 360)

  await page.evaluate(() => {
    const kept = JSON.parse(localStorage.getItem("rove.web.panels") ?? "{}")
    for (let n = 0; n < 60; n++) kept[`T-OTHER-${n}`] = { columns: [{ kind: "files" }], weights: {} }
    localStorage.setItem("rove.web.panels", JSON.stringify(kept))
  })
  await page.reload()
  await row(page, SESSION).waitFor()
  await page.waitForTimeout(500)
  check("60 other panels later, session B opens with no panel", (await panel(page).count()) === 0)
  expect("60 other panels later, session B's width", await withBrowser(page, SESSION), 360)
  expect("60 other panels later, untouched C", await withBrowser(page, UNTOUCHED), untouched)
  await page.close()

  const bot = await browser.newPage({ viewport: WIDE })
  await bot.addInitScript(() => {
    localStorage.setItem("rove.web.panelWidth", "1000")
    localStorage.setItem("rove.web.panelOpen", "1")
    localStorage.setItem("rove.web.panels", JSON.stringify({ "B-ALFRED": { columns: [{ kind: "bot" }], weights: {} } }))
  })
  await start(bot)
  expect("Bot column alone, old shared width discarded", await open(bot, OTHER_BOT), 380)
  await bot.close()

  const desktop = await browser.newPage({ viewport: WIDE })
  await desktop.addInitScript(() => {
    const tab = { kind: "browser", active: "t1", tabs: [{ id: "t1", urls: ["http://localhost:4999/"], at: 0 }] }
    const saved = (width: number) => ({ columns: [tab], weights: {}, width })
    if (!localStorage.getItem("rove.web.panels"))
      localStorage.setItem("rove.web.panels", JSON.stringify({ "B-MOMO": saved(700), "T-WORK": saved(400) }))
    localStorage.setItem("rove.web.panelOpen", "1")
    const views: Record<string, unknown> = {}
    Reflect.set(window, "__views", views)
    const info = (panelKey: string, url: string) => ({ id: panelKey, panelKey, url, title: "page", owner: "human" })
    const own: Record<string, unknown> = {
      attach: async (o: { panelKey: string; url: string }) => info(o.panelKey, o.url),
      navigate: async (id: string, url: string) => info(id, url),
      setBounds: async (id: string, bounds: unknown) => void Object.assign(views, { [id]: bounds }),
      setVisible: async (id: string, on: boolean) => void (on || delete views[id]),
    }
    Reflect.set(window, "roveDesktop", {
      browser: new Proxy(own, {
        get: (at, key: string) => at[key] ?? (key.startsWith("on") ? () => () => {} : async () => null),
      }),
    })
  })
  await start(desktop)
  const placed = async (id: string, width: number) => {
    const got = await settled(desktop)
    expect(`desktop ${id} panel`, got, width)
    await desktop.waitForTimeout(400)
    const views = await desktop.evaluate(
      () => Reflect.get(window, "__views") as Record<string, { x: number; width: number }>,
    )
    const view = views[`${id}:t1`]
    const edge = await panel(desktop).evaluate((el) => el.getBoundingClientRect().left)
    check(
      `desktop ${id} native page sits in its panel, alone`,
      Object.keys(views).length === 1 && !!view && Math.abs(view.x - edge) <= 12 && Math.abs(view.width - width) <= 12,
      { views, edge },
    )
  }
  await open(desktop, BOT)
  await placed(BOT, 700)
  await open(desktop, SESSION)
  await placed(SESSION, 400)
  await pull(desktop, -100)
  await placed(SESSION, 500)
  await open(desktop, BOT)
  await placed(BOT, 700)
  await grip(desktop).focus()
  await desktop.keyboard.press("ArrowRight")
  await placed(BOT, 684)
} catch (err) {
  failures.push(err instanceof Error ? (err.message.split("\n")[0] ?? "") : String(err))
} finally {
  await browser.close()
  server.kill()
  await server.exited
}
if (failures.length > 0) {
  console.error(`${failures.length} failed:\n${failures.map((f) => `  ${f}`).join("\n")}`)
  process.exit(1)
}
console.log("panel width: all steps passed")
