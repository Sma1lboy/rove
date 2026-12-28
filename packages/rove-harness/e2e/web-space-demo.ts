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
      await page.keyboard.type("lost")
      await page.keyboard.press("F4")
      const back = await page.waitForFunction(() => document.activeElement?.matches("form[data-composer] textarea"), null, { timeout: 5_000 }).then(() => true, () => false)
      await page.keyboard.type(" two")
      const typed = await box.inputValue()
      check(`${name}: above a chat, each side gets its own keys, and F4 goes back to the message box`, back && typed === "one two", { back, typed })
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
