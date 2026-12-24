import type { Page } from "@playwright/test"
import { engine } from "./browser.ts"
import { step } from "./steps.ts"
import { openWebSite } from "./web-site.ts"

const OUT = process.env.BOT_SHOTS as string
const site = await openWebSite(undefined)
const browser = await engine.launch()
const DESKTOP = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 }
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 3 }
let bad = 0

async function shot(name: string, view: object, act: (page: Page) => Promise<void>) {
  const context = await browser.newContext(view)
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  try {
    await page.goto(`${site.origin}/demo.html?bots`)
    await page.getByText("payments-api").first().waitFor()
    await act(page)
    await page.waitForTimeout(2500)
    step()
  } catch (err) {
    bad++
    console.log(`FAIL ${name}: ${String(err).split("\n").slice(0, 6).join(" ")}`)
  }
  await page.screenshot({ path: `${OUT}/${name}.png` })
  await context.close()
}
const row = (page: Page, name: string) => page.getByRole("button", { name }).filter({ visible: true }).first()

await shot("desktop-list", DESKTOP, async () => {})
await shot("desktop-bot", DESKTOP, async (page) => {
  await row(page, "Yuzu").click()
})
await shot("desktop-look", DESKTOP, async (page) => {
  await page.evaluate(() => 0)
  await row(page, "Yuzu").click({ button: "right" })
  await page.getByText("Change look").filter({ visible: true }).first().click()
})
await shot("phone-list", PHONE, async () => {})
await shot("phone-bot", PHONE, async (page) => {
  await row(page, "Yuzu").tap()
})
await shot("phone-look", PHONE, async (page) => {
  await page.goto(`${site.origin}/demo.html?bots`)
  await row(page, "Yuzu").tap()
  await page.locator("[data-bot-head]").filter({ visible: true }).first().tap()
})
await browser.close()
await site.close?.()
if (bad) process.exit(1)
process.exit(0)
