import { mkdirSync } from "node:fs"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { type Browser, chromium, webkit } from "@playwright/test"
import { useOwnTemp } from "../../../scripts/pre-pr-env.mjs"
import { step } from "./steps.ts"

const { values: flags } = parseArgs({ options: { out: { type: "string" } } })
const WEB = resolve(import.meta.dirname, "../../rove-web")
const CARDS = ["Write the release notes", "Try the build on a phone", "Tell the testers", "Added by a guest"]
const failures: string[] = []
function check(what: string, ok: boolean, saw: unknown = ""): void {
  step()
  console.log(`${ok ? "✓" : "✗"} ${what}${ok ? "" : `: ${JSON.stringify(saw)}`}`)
  if (!ok) failures.push(what)
}

const dir = join(useOwnTemp(), "demo")
const built = Bun.spawnSync(["bun", "x", "vite", "build", "--config", "vite.demo.config.ts", "--outDir", dir, "--emptyOutDir"], { cwd: WEB })
if (built.exitCode !== 0) throw new Error(`the demo did not build\n${built.stdout}${built.stderr}`)
if (flags.out) mkdirSync(flags.out, { recursive: true })

async function walk(browser: Browser, app: string, under: string, phone: boolean): Promise<void> {
  const name = `${app} ${phone ? "phone" : "desktop"}`
  const missing: string[] = []
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      const { pathname } = new URL(req.url)
      const file = Bun.file(join(dir, pathname.slice(under.length)))
      if (pathname.startsWith(`${under}/`) && (await file.exists())) return new Response(file)
      missing.push(pathname)
      return new Response("", { status: 404 })
    },
  })
  const context = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 800 }, hasTouch: phone })
  const page = await context.newPage()
  page.setDefaultTimeout(20_000)
  const shot = (what: string) =>
    flags.out ? page.screenshot({ path: join(flags.out, `${browser.browserType().name()}-${under ? "folder" : "root"}-${phone ? "phone" : "desktop"}-${what}.png`), animations: "disabled" }) : undefined
  try {
    await page.goto(`${server.url.origin}${under}/demo.html?bots`)
    await page.getByRole("button", { name: "Alfred" }).filter({ visible: true }).first().click()
    const widget = page.locator('iframe[src$="widget-frame.html"]').contentFrame().getByText("贷款月供")
    const drawn = await widget.waitFor().then(() => true, () => false)
    check(`${name}: a widget in a chat is drawn`, drawn, missing)

    await page.goto(`${server.url.origin}${under}/demo.html?bots`)
    if (phone) await page.locator('[data-phone-tabs] [data-tab="more"]').click()
    await page.getByText("Release board", { exact: true }).filter({ visible: true }).first().click()
    const space = page.locator("[data-space] iframe[data-space-seen]").contentFrame().locator("iframe").contentFrame()
    await space.locator("li").first().waitFor().catch(() => {})
    const cards = await space.locator("li").allInnerTexts().catch((err: Error) => [err.message])
    check(`${name}: the space opens with its data`, JSON.stringify(cards) === JSON.stringify(CARDS), { cards, missing })
    await shot("space")
    if (!phone) {
      const bot = page.getByRole("button", { name: "Yuzu" }).filter({ visible: true }).first()
      await bot.click()
      await bot.click({ button: "right" })
      await page.getByText("above the chat").click()
      const pinned = page.locator("[data-pinned-page] iframe[data-space-seen]")
      await pinned.contentFrame().locator("iframe").contentFrame().locator("li").first().waitFor()
      const box = page.locator("form[data-composer] textarea").filter({ visible: true }).first()
      await box.click()
      await page.keyboard.type("one")
      await pinned.click({ position: { x: 300, y: 200 } })
      await page.waitForFunction(() => document.activeElement?.tagName === "IFRAME")
      await page.waitForTimeout(200)
      const inside = await page.evaluate(() => document.activeElement?.tagName === "IFRAME")
      check(`${name}: a click into the space right after typing stays there`, inside)
      await page.keyboard.type("lost")
      await page.keyboard.press("F4")
      const back = await page.waitForFunction(() => document.activeElement?.matches("form[data-composer] textarea"), null, { timeout: 5_000 }).then(() => true, () => false)
      await page.keyboard.type(" two")
      const typed = await box.inputValue()
      check(`${name}: above a chat, each side gets its own keys, and F4 goes back to the message box`, back && typed === "one two", { back, typed })
      await pinned.hover({ position: { x: 300, y: 200 } })
      await box.focus()
      await page.keyboard.type("!")
      await pinned.evaluate((el: HTMLIFrameElement) => el.focus())
      await page.waitForTimeout(200)
      const kept = await page.evaluate(() => document.activeElement?.matches("form[data-composer] textarea") ?? false)
      check(`${name}: a page cannot take the keyboard while someone types, even under a resting mouse`, kept)

      const at = await box.boundingBox()
      const rest = { x: (at?.x ?? 0) + 60, y: (at?.y ?? 0) - 60 }
      await page.mouse.move(rest.x - 10, rest.y)
      await page.mouse.move(rest.x, rest.y)
      await box.focus()
      await page.evaluate(() => {
        Reflect.set(window, "__overs", 0)
        addEventListener("pointerover", (e) => (e.target as Element).tagName === "IFRAME" && Reflect.set(window, "__overs", Reflect.get(window, "__overs") + 1), true)
      })
      await page.keyboard.type("?")
      await pinned.evaluate((el: HTMLIFrameElement, { x, y }) => Object.assign(el.style, { position: "fixed", zIndex: "99", left: `${x - 100}px`, top: `${y - 100}px`, width: "200px", height: "200px" }), rest)
      await page.waitForFunction(() => Reflect.get(window, "__overs") > 0, null, { timeout: 400 }).catch(() => {})
      const slid = await page.evaluate(({ x, y }) => ({ under: document.elementFromPoint(x, y)?.tagName, overs: Reflect.get(window, "__overs") }), rest)
      await pinned.evaluate((el: HTMLIFrameElement) => el.focus())
      await page.waitForTimeout(100)
      const hover = await pinned.evaluate((el) => el.matches(":hover"))
      await page.keyboard.type("+")
      const last = await box.inputValue()
      check(`${name}: nor when it slides under a mouse that did not move`, slid.under === "IFRAME" && last.endsWith("?+"), { slid, hover, last })
      await pinned.evaluate((el: HTMLIFrameElement) => el.removeAttribute("style"))
      await shot("pinned")
      const own = page.locator(".rail-nav-row").filter({ hasText: "Dispatch" })
      await own.click({ button: "right" })
      await page.getByText("Hide from sidebar", { exact: true }).click()
      await own.waitFor({ state: "detached" })
      await page.locator(".rail-nav-row").filter({ hasText: "Mods" }).click()
      await page.getByText("Installed", { exact: true }).first().click()
      await page.locator('[data-hidden-page="mod:demo.dispatch"]').getByText("Show in sidebar").click()
      await own.waitFor()
      check(`${name}: a mod's own page can be hidden and put back`, true)
    }
    await page.goto(`${server.url.origin}${under}/demo.html?bots&sessions=120`)
    if (phone) await page.locator('[data-phone-tabs] [data-tab="more"]').click()
    await page.getByText("Release board", { exact: true }).filter({ visible: true }).first().click()
    await page.locator(phone ? '[data-nav="space-more"]' : "[data-space-more]").filter({ visible: true }).click()
    await page.getByText(phone ? "Open for a session…" : "Show above a chat…").click()
    const picks = page.locator("[data-session-pick]").getByRole("option")
    await picks.first().waitFor()
    const [few, tall] = [await picks.count(), (await page.locator("[data-session-pick]").boundingBox())?.height]
    await page.locator("[data-session-pick] input").fill("split billing work/77")
    const none = await picks.count()
    await page.locator("[data-session-pick] input").fill("split login")
    await picks.nth(8).waitFor({ state: "detached" })
    const found = await picks.allInnerTexts()
    const still = (await page.locator("[data-session-pick]").boundingBox())?.height
    check(`${name}: with 120 more sessions the picker shows a few, finds by typing, and keeps its size`, few === 8 && none === 0 && found.length === 3 && found.every((text) => text.startsWith("Split login page")) && Math.abs((tall ?? 0) - (still ?? 9)) < 1, { few, none, found, tall, still })
    await shot("pick")
    await (phone ? picks.nth(1).tap() : picks.nth(1).click())
    const closed = await page.locator("[data-session-pick]").waitFor({ state: "detached", timeout: 5_000 }).then(() => true, () => false)
    if (!phone) await page.locator("[data-pinned-page] iframe[data-space-seen]").waitFor()
    check(`${name}: a session found by typing opens`, closed)
    check(`${name}: nothing the demo asked for is missing`, missing.length === 0, missing)
  } catch (err) {
    check(`${name}: the walk got to its end`, false, { err: String(err).slice(0, 400), missing })
    await shot("stuck")
  } finally {
    await context.close()
    server.stop(true)
  }
}

const browser = await (process.env.ROVE_WALK_BROWSER === "webkit" ? webkit : chromium).launch()
for (const [app, under] of [["at the root, as on iPhone,", ""], ["in a folder, as on Android,", "/assets/demo-web"]] as const)
  for (const phone of [false, true]) await walk(browser, app, under, phone)
await browser.close()
console.log(failures.length ? `${failures.length} failed` : "all passed")
process.exit(failures.length ? 1 : 0)
