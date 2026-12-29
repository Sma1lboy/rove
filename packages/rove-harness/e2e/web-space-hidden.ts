import { writeFileSync } from "node:fs"
import type { BrowserContext, Page } from "@playwright/test"
import { PAD, placeSpace } from "./spaces/pad.ts"
import { context, say, shot as shoot, until } from "./spaces/people.ts"
import { type Stage, check, engine, out, step, walk } from "./spaces/stage.ts"
import { api } from "./tour/seed.ts"

const PADS = "Scratchpad"
const LIST = "Reading list"
const HERE = "Fix login redirect loop"
const THERE = "Upgrade React to 19"
const HIDE = say("rail.hidden.hide")
const SHOW = say("rail.hidden.show")
const shot = async (page: Page, name: string) => {
  await page.waitForTimeout(450)
  await shoot({ who: "", page } as never, out, `hidden-${engine}-${name}`)
}
const seen = (page: Page, text: string) => page.getByText(text, { exact: true }).filter({ visible: true })
const gone = (page: Page, css: string) => until(async () => (await page.locator(css).filter({ visible: true }).count()) === 0)

async function onDesktop({ browser }: Stage, url: string, opened: BrowserContext[]) {
  const look = await context({ browser, phone: false })
  opened.push(look)
  const page = await look.newPage()
  const link = (title: string) => page.locator(".rail-nav-row").filter({ hasText: title })
  const row = (title: string) => page.locator(".rail").getByText(title, { exact: true }).first()
  const pinned = page.locator("[data-pinned-page]:not([inert]) [data-space-seen]")
  const pad = pinned.contentFrame().frameLocator("iframe").locator("body")
  const linkGone = (title: string) => until(async () => (await link(title).count()) === 0)
  await page.goto(url)
  await link(PADS).waitFor()
  await check("both spaces are in the sidebar to begin with", (await link(LIST).count()) === 1)
  await row(THERE).click()
  await page.locator(".split-leaf, .term-host").first().waitFor()
  await row(HERE).click()
  await page.locator(".split-leaf, .term-host").first().waitFor()

  await link(PADS).click()
  await page.locator(".page [data-space] [data-space-seen]").waitFor()
  await page.locator("[data-space-more]").click()
  await seen(page, say("spaces.pin.to")).waitFor()
  await shot(page, "page-menu")
  await seen(page, say("spaces.pin.to")).click()
  const picks = page.locator("[data-session-pick]").getByRole("option")
  await picks.first().waitFor()
  await shot(page, "pick")
  const names = (await picks.allInnerTexts()).map((text) => text.split("\n")[0])
  await check("the sessions used last come first", names[0] === HERE && names[1] === THERE, names)
  await picks.nth(1).click()
  await pinned.waitFor()
  await check("picking one opens that session with the space above it", (await page.locator("[data-pinned-space]").count()) === 1 && (await page.locator("[data-space]").count()) === 1)
  const session = await until(async () => ((await pad.getAttribute("data-session")) ?? "").length > 10)
  await check("and the page knows the session", session, await pad.getAttribute("data-session"))

  await link(PADS).click({ button: "right" })
  await seen(page, HIDE).click()
  await check("a right-click in the sidebar hides it", await linkGone(PADS))
  await check("the other one stays", (await link(LIST).count()) === 1)
  await shot(page, "hidden-toast")
  await check("it stays above the session", await pinned.isVisible())
  await seen(page, say("rail.hidden.undo")).click()
  await link(PADS).waitFor()
  await check("Undo brings it back", true)

  await link(PADS).click({ button: "right" })
  await seen(page, HIDE).click()
  await linkGone(PADS)
  await link(LIST).click()
  await page.locator("[data-space-more]").click()
  await seen(page, HIDE).waitFor()
  await check("a space that does not say it goes above a chat does not offer it on its page", (await seen(page, say("spaces.pin.to")).count()) === 0)
  await seen(page, HIDE).click()
  await check("the last one can be hidden from its own page, which stays open", (await linkGone(LIST)) && (await page.locator(".page [data-space]").isVisible()))
  const kept = () => (api(at.home, ["space-list"]).spaces as { title: string }[]).map(({ title }) => title).sort().join()
  await check("both are still installed", kept() === [LIST, PADS].sort().join(), kept())
  await page.reload()
  await row(HERE).waitFor()
  await page.waitForTimeout(800)
  await check("a reload keeps them hidden", (await link(PADS).count()) + (await link(LIST).count()) === 0)

  await row(HERE).click()
  const dots = page.locator("[data-spaces-open]")
  const alone = (await dots.getAttribute("data-block-one")) !== null
  if (alone) {
    await check("nor in a session", (await dots.getAttribute("aria-label")) === say("spaces.pin.add").replace("{title}", PADS))
    await dots.click()
  } else {
    await dots.click()
    await seen(page, say("spaces.pin.add").replace("{title}", PADS)).waitFor()
    await check("nor in a session", (await seen(page, say("spaces.pin.add").replace("{title}", LIST)).count()) === 0)
    await seen(page, say("spaces.pin.add").replace("{title}", PADS)).click()
  }
  await pinned.waitFor()
  await check("a hidden space still opens above a session", true)

  await page.locator(".rail-nav-row").filter({ hasText: "Mods" }).click()
  await seen(page, "Installed").first().click()
  const list = page.locator("[data-rail-hidden]")
  await list.waitFor()
  await shot(page, "mods")
  await check("the Mods page lists both", (await list.locator("[data-hidden-page]").count()) === 2)
  const entry = list.locator("[data-hidden-page]").filter({ hasText: PADS })
  await entry.getByRole("button", { name: PADS, exact: true }).click()
  await check("and opens one from there", await until(async () => page.locator(".page [data-space] [data-space-seen]").first().isVisible()))
  await page.locator("[data-space-more]").click()
  await seen(page, SHOW).click()
  await link(PADS).waitFor()
  await check("its own page puts it back too", (await link(LIST).count()) === 0)
  await link(PADS).click({ button: "right" })
  await seen(page, HIDE).click()
  await seen(page, say("rail.hidden.undo")).waitFor()
  await page.locator("[data-space-more]").click()
  await seen(page, SHOW).click()
  await check("the note that it is hidden goes when it is back", await until(async () => (await seen(page, say("rail.hidden.undo")).count()) === 0, 3_000))
}

async function onPhone({ browser }: Stage, url: string, opened: BrowserContext[]) {
  const look = await context({ browser, phone: true })
  opened.push(look)
  const page = await look.newPage()
  const more = (title: string) => page.locator("[data-more-row]").filter({ hasText: title })
  const tab = (name: string) => page.locator(`[data-phone-tabs] [data-tab="${name}"]`)
  await page.goto(url)
  await seen(page, HERE).first().waitFor()
  await tab("more").tap()
  await more(PADS).waitFor()
  await check("what was hidden on the desktop is hidden on the phone", (await more(LIST).count()) === 0)
  await more(PADS).tap()
  const pad = page.frameLocator("[data-space-seen]").frameLocator("iframe").locator("body")
  await pad.waitFor()
  const dots = page.locator('[data-nav="space-more"]').filter({ visible: true })
  await dots.tap()
  await seen(page, say("spaces.pin.openIn")).waitFor()
  await page.waitForTimeout(400)
  await shot(page, "phone-menu")
  await seen(page, say("spaces.pin.openIn")).tap()
  await page.locator("[data-session-pick]").getByText(HERE, { exact: true }).tap()
  await check("picking a session opens the space for it, full screen", await until(async () => ((await pad.getAttribute("data-session")) ?? "").length > 10), await pad.getAttribute("data-session").catch(() => null))
  await page.locator('[data-nav="back"]').filter({ visible: true }).first().tap()
  await check("back returns to that session", await gone(page, "[data-space]"))

  await page.locator('[data-nav="back"]').filter({ visible: true }).first().tap()
  await tab("more").tap()
  await more(PADS).tap()
  await pad.waitFor()
  await dots.tap()
  await seen(page, HIDE).tap()
  await page.reload()
  await tab("more").tap()
  await more("Mods").waitFor()
  await check("hidden on the phone, the last one is gone after a reload", (await more(PADS).count()) === 0)
  await more("Mods").tap()
  await page.locator("[data-mods-switch]").getByText("Installed", { exact: true }).tap()
  const hidden = page.getByRole("button", { name: LIST, exact: true })
  await hidden.scrollIntoViewIfNeeded()
  await shot(page, "phone-mods")
  await hidden.tap()
  await seen(page, SHOW).tap()
  await check("the Mods page puts it back", await until(async () => (await hidden.count()) === 0))
  await page.goto(url)
  await tab("more").tap()
  await more(LIST).waitFor()
  await check("and it is in the list again", (await more(PADS).count()) === 0)
}

let at: Stage
await walk(
  async (stage, url) => {
    at = stage
    await step("desktop", (opened) => onDesktop(stage, url, opened))
    await step("phone", (opened) => onPhone(stage, url, opened))
  },
  (home) => {
    const { page, manifest } = api(home, ["space-create", "--title", PADS, "--id", "scratchpad", "--icon", "pencil"]) as Record<"page" | "manifest", string>
    writeFileSync(page, PAD)
    placeSpace(manifest, "sidebar", "chat")
    api(home, ["space-create", "--title", LIST, "--id", "reading-list"])
  },
)
