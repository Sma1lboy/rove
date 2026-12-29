import { writeFileSync } from "node:fs"
import type { BrowserContext, Page } from "@playwright/test"
import { PAD, placeSpace } from "./spaces/pad.ts"
import { context, say, shot as shoot, until } from "./spaces/people.ts"
import { type Stage, check, engine, out, step, walk } from "./spaces/stage.ts"
import { api } from "./tour/seed.ts"

const TITLE = "Scratchpad"
const OTHER = "Usage"
const HERE = "Fix login redirect loop"
const THERE = "Upgrade React to 19"
const named = (key: string) => say(key).replace("{title}", TITLE)
const shot = (page: Page, name: string) => shoot({ who: "", page } as never, out, `pinned-${engine}-${name}`)

function desk(page: Page) {
  const dock = page.locator("[data-pinned-space]")
  const frame = page.locator("[data-pinned-page]:not([inert]) [data-space-seen]")
  const pad = frame.contentFrame().frameLocator("iframe").locator("body")
  const row = (title: string) => page.locator(".rail").getByText(title, { exact: true }).first()
  const read = async (what: string) => (await pad.getAttribute(`data-${what}`)) ?? ""
  const strokes = async (count: number) => until(async () => (await read("strokes")) === String(count))
  const stroke = async (line: number) => {
    const box = await frame.boundingBox()
    if (!box) throw new Error("the pad is not on screen")
    await page.mouse.move(box.x + 120, box.y + 40 + line * 26)
    await page.mouse.down()
    for (let i = 1; i <= 24; i++) await page.mouse.move(box.x + 120 + i * 9, box.y + 40 + line * 26 + Math.sin(i / 2) * 9)
    await page.mouse.up()
  }
  const pin = async (title: string) => {
    await row(title).click({ button: "right" })
    await page.getByText(say("menu.more"), { exact: true }).last().click()
    const item = page.getByText(named("spaces.pin.add"), { exact: true })
    await item.waitFor()
    await shot(page, "menu")
    await item.click()
    await frame.waitFor()
    await until(async () => (await read("born")) !== "")
  }
  const dots = page.locator("[data-spaces-open]")
  const offered = async (): Promise<string[]> => {
    if ((await dots.getAttribute("data-block-one")) !== null) return [(await dots.getAttribute("aria-label")) ?? ""]
    await dots.click()
    const items = page.getByText(/above the chat$/).filter({ visible: true })
    await items.first().waitFor()
    const texts = await items.allInnerTexts()
    await page.keyboard.press("Escape")
    return texts
  }
  const choose = async (key: "add" | "remove") => {
    const alone = (await dots.getAttribute("data-block-one")) !== null
    await dots.click()
    if (!alone) await page.getByText(named(`spaces.pin.${key}`), { exact: true }).click()
  }
  const tall = async () => Math.round((await frame.boundingBox())?.height ?? 0)
  return { dock, frame, pad, row, read, strokes, stroke, pin, tall, dots, choose, offered }
}

const heightsAfter = (page: Page, press: () => Promise<void>) =>
  page
    .evaluate(() => {
      const box = document.querySelector("[data-pinned-space] > :nth-child(2)") as HTMLElement
      const seen = new Set<number>()
      const end = performance.now() + 700
      const look = () => {
        seen.add(Math.round(box.getBoundingClientRect().height))
        if (performance.now() < end) requestAnimationFrame(look)
      }
      look()
      Object.assign(window, { heights: seen })
    })
    .then(press)
    .then(() => page.waitForTimeout(750))
    .then(() => page.evaluate(() => (window as unknown as { heights: Set<number> }).heights.size))

const resizes = (page: Page) => page.evaluate(() => (window as unknown as { resizes: number }).resizes)

async function onDesktop({ browser, line, home }: Stage, url: string, opened: BrowserContext[]) {
  const look = await context({ browser, phone: false })
  opened.push(look)
  await look.addInitScript(() => {
    const write = JSON.stringify
    Object.assign(window, { resizes: 0 })
    JSON.stringify = ((value: { op?: string }, ...rest: []) => {
      if (value?.op === "term.resize") (window as unknown as { resizes: number }).resizes++
      return write(value, ...rest)
    }) as typeof JSON.stringify
  })
  const page = await look.newPage()
  const { dock, frame, row, read, strokes, stroke, pin, tall, dots, choose, offered } = desk(page)
  await page.goto(url)
  await row(HERE).click()
  await page.locator(".split-leaf, .term-host").first().waitFor()
  await check("a session nobody pinned anything to shows nothing new", (await dock.count()) === 0)
  await shot(page, "before")
  const settled = () => page.waitForTimeout(1_000)
  await settled()
  await check("with two spaces and neither made for it, there is no button at the top right", (await dots.count()) === 0)
  const link = (title: string) => page.locator(".rail-nav-row").filter({ hasText: title })
  await link(TITLE).waitFor()
  placeSpace(manifest, "chat")
  await dots.waitFor()
  await check("and it leaves the sidebar, where the other one stays", (await until(async () => (await link(TITLE).count()) === 0)) && (await link(OTHER).count()) === 1)
  const offer = await offered()
  await check("once one says it goes above a chat, the button offers that one only", offer.join() === named("spaces.pin.add"), offer)
  await shot(page, "offered")

  await pin(HERE)
  const session = await read("session")
  await check("the page knows which session it is above", session.length > 10, session)
  await stroke(1)
  await stroke(2)
  await check("strokes are drawn", await strokes(2), await read("strokes"))
  const saved = () => JSON.stringify(api(home, ["space-get", "--space", "local.scratchpad/board"]))
  await check("and kept for this session", await until(async () => saved().split(`s/${session}/el/`).length === 3), saved().slice(0, 300))
  await page.waitForTimeout(400)
  await shot(page, "open")

  const before = await tall()
  const grip = await dock.locator("[data-grip]").boundingBox()
  const sent = await resizes(page)
  await page.mouse.move((grip?.x ?? 0) + 200, (grip?.y ?? 0) + 2)
  await page.mouse.down()
  await page.mouse.move((grip?.x ?? 0) + 210, (grip?.y ?? 0) - 118, { steps: 20 })
  const during = (await resizes(page)) - sent
  await page.mouse.up()
  await page.waitForTimeout(500)
  await check("its lower edge drags", Math.abs(before - 120 - (await tall())) <= 3, [before, await tall()])
  await check("the terminal is resized once, after the drag", during === 0 && (await resizes(page)) - sent <= 1, [during, (await resizes(page)) - sent])
  const height = await tall()

  await dock.getByRole("button", { name: named("spaces.pin.page"), exact: true }).click()
  const whole = page.locator(".page [data-space] [data-space-seen]").contentFrame().frameLocator("iframe").locator("body")
  await check("it opens as a page, with what this session has in it", await until(async () => (await whole.getAttribute("data-strokes")) === "2" && (await whole.getAttribute("data-session")) === session))
  await shot(page, "page")
  await page.locator("[data-space-more]").click()
  await page.getByText(say("spaces.pin.to"), { exact: true }).click()
  const picks = page.locator("[data-session-pick]").getByRole("option")
  await picks.first().waitFor()
  await shot(page, "pick")
  await picks.filter({ hasText: THERE }).click()
  await frame.waitFor()
  await check("and from there it goes above another session", await until(async () => (await read("session")).length > 10 && (await read("session")) !== session), await read("session"))
  await choose("remove")
  await dock.waitFor({ state: "detached" })
  await row(HERE).click()
  await frame.waitFor()

  await row(THERE).click()
  await frame.waitFor({ state: "detached" })
  await check("another session does not show it", (await dock.count()) === 0)
  await choose("add")
  await frame.waitFor()
  await until(async () => (await read("born")) !== "")
  await choose("remove")
  await dock.waitFor({ state: "detached" })
  await choose("add")
  await frame.waitFor()
  await until(async () => (await read("born")) !== "")
  await check("the button at the top right shows it, takes it away and shows it again; here it starts empty", (await read("strokes")) === "0" && (await read("session")) !== session, await read("strokes"))
  await stroke(3)
  await strokes(1)
  await row(HERE).click()
  await frame.waitFor()
  await check("coming back finds the strokes of this session", await strokes(2), await read("strokes"))
  const born = await read("born")
  await row(THERE).click()
  await row(HERE).click()
  await page.getByText("Kanban", { exact: true }).first().click()
  await frame.waitFor({ state: "detached" })
  await row(HERE).click()
  await frame.waitFor()
  await check("switching away and back does not load the page again", (await read("born")) === born)

  const folding = await heightsAfter(page, () => dock.getByRole("button", { name: TITLE, exact: true }).click())
  await check("it folds with motion", folding > 3, folding)
  await check("and leaves its name", (await frame.count()) === 0 && (await dock.isVisible()))
  await shot(page, "folded")
  await page.reload()
  await dock.waitFor()
  await check("a reload keeps it folded", (await frame.count()) === 0)
  await dock.getByRole("button", { name: TITLE, exact: true }).click()
  await frame.waitFor()
  await until(async () => (await tall()) === height)
  await check("and its height and strokes come back", (await strokes(2)) && Math.abs((await tall()) - height) <= 1, [height, await tall()])

  await stroke(4)
  await stroke(5)
  await stroke(6)
  await page.keyboard.press("r")
  await check("a key goes to the page that was clicked", await until(async () => (await read("typed")).endsWith("r")), await read("typed"))
  await page.keyboard.press("Control+k")
  const palette = page.getByRole("dialog").filter({ visible: true }).first()
  await check("and Rove's own shortcut still works", await until(async () => palette.isVisible(), 4_000))
  await page.keyboard.press("Escape")
  await strokes(5)

  line.offline(true)
  line.cut()
  await stroke(7)
  await check("a stroke made without a connection says it is not saved", await page.locator('[data-space-unsaved="waiting"]').waitFor({ timeout: 8_000 }).then(() => true, () => false))
  await shot(page, "unsaved")
  await row(THERE).click()
  await row(HERE).click()
  await check("it is still there after a switch", await strokes(6), await read("strokes"))
  await page.close()
  line.offline(false)
  const again = await look.newPage()
  const next = desk(again)
  await again.goto(url)
  await next.row(HERE).click()
  await next.frame.waitFor()
  await check("a page closed before it was saved loses nothing", (await next.strokes(6)) && (await until(async () => saved().split(`s/${session}/el/`).length === 7)), await next.read("strokes"))

  await again.setViewportSize({ width: 1000, height: 560 })
  await again.waitForTimeout(500)
  const rest = await again.evaluate(() => {
    const dock = document.querySelector("[data-pinned-space]")?.getBoundingClientRect()
    return (document.querySelector("main.workspace")?.getBoundingClientRect().bottom ?? 0) - (dock?.bottom ?? 0)
  })
  await check("a small window leaves room for the session", rest >= 330, rest)
  await shot(again, "small")
  placeSpace(manifest)
  await next.row(THERE).click()
  await next.choose("remove")
  await next.dock.waitFor({ state: "detached" })
  await next.dots.waitFor({ state: "detached" })
  await next.row(HERE).click()
  await next.frame.waitFor()
  await check("a space that stops saying so stays where it was put, and can be taken away for good", await next.dock.isVisible())
  await next.dock.getByRole("button", { name: named("spaces.pin.remove"), exact: true }).click()
  await next.dock.waitFor({ state: "detached" })
  await check("then the button is gone", await until(async () => (await next.dots.count()) === 0))
  placeSpace(manifest, "chat")
  await next.dots.waitFor()
  await check("it is taken away with its page", (await again.locator("[data-pinned-page]").count()) <= 1)
}

async function onPhone({ browser }: Stage, url: string, opened: BrowserContext[]) {
  const look = await context({ browser, phone: true })
  opened.push(look)
  const page = await look.newPage()
  await page.goto(url)
  await page.locator('[data-phone-tabs] [data-tab="more"]').tap()
  const more = page.locator("[data-more-row]")
  await more.filter({ hasText: OTHER }).waitFor()
  await check("on a phone it is not under More, where the other one is", (await more.filter({ hasText: TITLE }).count()) === 0)
  await page.locator('[data-phone-tabs] [data-tab="sessions"]').tap()
  await page.getByText(HERE, { exact: true }).filter({ visible: true }).first().tap()
  await page.locator("[data-phone-tabs], main").first().waitFor()
  await page.locator('[data-nav="spaces"]').filter({ visible: true }).tap()
  await page.getByText(named("spaces.pin.open"), { exact: true }).filter({ visible: true }).tap()
  const pad = page.frameLocator("[data-space-seen]").frameLocator("iframe").locator("body")
  await check("on a phone it opens over the whole screen, for that session", await until(async () => (await pad.getAttribute("data-strokes")) === "6"), await pad.getAttribute("data-strokes"))
  await shot(page, "phone")
  await page.locator('[data-nav="space-more"]').filter({ visible: true }).tap()
  await page.getByText(say("spaces.pin.openIn"), { exact: true }).filter({ visible: true }).tap()
  await page.locator("[data-session-pick]").getByText(HERE, { exact: true }).tap()
  await check("its own menu opens it for a session too", await until(async () => (await pad.getAttribute("data-strokes")) === "6" && (await page.locator("[data-session-pick]").count()) === 0))
  await page.locator('[data-nav="back"]').filter({ visible: true }).first().tap()
  await check("back returns to that session", await until(async () => (await page.locator("main").getByText(HERE, { exact: true }).filter({ visible: true }).count()) > 0 && (await page.locator("[data-space]").count()) === 0))
  await check("and nothing is pinned above the chat", (await page.locator("[data-pinned-space]").count()) === 0)
}

let manifest = ""
await walk(
  async (at, url) => {
    await step("desktop", (opened) => onDesktop(at, url, opened))
    await step("phone", (opened) => onPhone(at, url, opened))
  },
  (home) => {
    const made = api(home, ["space-create", "--title", TITLE, "--id", "scratchpad", "--icon", "pencil"]) as Record<"page" | "manifest", string>
    manifest = made.manifest
    writeFileSync(made.page, PAD)
    api(home, ["space-create", "--title", OTHER, "--id", "usage"])
  },
)
