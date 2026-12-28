import { engine } from "./browser.ts"
import { step } from "./steps.ts"
import { openWebSite } from "./web-site.ts"

const STEP_MS = 10_000
const site = await openWebSite(process.env.ROVE_SHARE_PANEL_URL)
const shots = process.env.ROVE_SHARE_PANEL_SHOTS
const failures: string[] = []
const chromium = engine.name() === "chromium"
const browser = await engine.launch()

try {
  for (const phone of [false, true]) {
    const where = phone ? "phone" : "desktop"
    const context = await browser.newContext({
      viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      hasTouch: phone,
      ...(chromium ? { permissions: ["clipboard-read", "clipboard-write"] } : {}),
    })
    const page = await context.newPage()
    page.setDefaultTimeout(STEP_MS)
    const check = (ok: boolean, what: string) => {
      step()
      if (!ok) failures.push(`${where}: ${what}`)
    }
    const press = (sel: string) => {
      const at = page.locator(sel).filter({ visible: true }).first()
      return phone ? at.tap() : at.click()
    }
    const seen = (sel: string) =>
      page
        .locator(sel)
        .first()
        .waitFor({ state: "visible", timeout: 5000 })
        .then(
          () => true,
          () => false,
        )
    const settled = () => page.locator("[data-share-go]:not([data-copied])").waitFor()
    const rows = () => page.locator("[data-share-row]").evaluateAll((all) => all.map((el) => (el as HTMLElement).dataset.shareRow))
    const shot = async (name: string) => {
      if (!shots) return
      await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running")).catch(() => {})
      await page.screenshot({ path: `${shots}/share-${where}-${name}.png` })
    }
    try {
      await page.goto(`${site.origin}/demo.html?lag=400`)
      const row = page.getByRole("button", { name: /Add pagination to invoices/ }).filter({ visible: true }).first()
      await (phone ? row.tap() : row.click())
      await press(phone ? "[data-nav=share]" : "[data-share-open]")

      await press('[data-share-go="watch"]')
      check(await seen('[data-share-go="watch"][data-copied]'), "the Watch link was made but not copied in the same press")
      check((await page.locator('[data-share-created="watch"] input').inputValue()).startsWith("http"), "no Watch link is shown")
      await shot("watch")

      await press('[data-role="work"]')
      await settled()
      check(await page.locator('[data-share-go="work"]').isDisabled(), "a Work together link can be made without a name")
      await page.locator("[data-participant-name]").fill("Sam")
      await press('[data-share-go="work"]')
      check(await seen('[data-share-go="work"][data-copied]'), "the link for Sam was made but not copied in the same press")
      check(await seen('[data-share-row="demo-sam"]'), "Sam has a link and is not listed under Who can get in")
      check((await page.locator("[data-participant-name]").count()) === 0, "an empty name field still shows beside Sam's link")
      await shot("work")

      await press('[data-role="watch"]')
      const again = page.locator('[data-share-go="watch"]')
      await settled()
      check((await again.innerText()).startsWith("Copy link"), "back on Watch the button would replace the link in use")
      check((await page.locator('[data-share-created="watch"] input').inputValue()).startsWith("http"), "the Watch link is gone after making another")

      await page.locator('[data-share-row="watch"]').getByRole("button", { name: "Stop", exact: true }).click()
      check((await rows()).includes("watch"), "Stop ended the Watch link without asking")
      await shot("stop-asks")
      await page.getByRole("button", { name: "Stop", exact: true }).last().click()
      await page.locator('[data-share-row="watch"]').waitFor({ state: "detached" })
      check((await again.innerText()).startsWith("Copy link"), "after Stop the button does not offer a fresh link")
      await press('[data-share-go="watch"]')
      await page.locator('[data-share-row="watch"]').waitFor()
      await settled()
      const asks = await page.getByText("Stop this link?", { exact: false }).filter({ visible: true }).count()
      check(asks === 0, "a link made after Stop comes with the Stop question already open")
      await shot("made-again")
    } catch (err) {
      failures.push(`${where}: ${err instanceof Error ? err.message.split("\n")[0] : String(err)}`)
    }
    await context.close()
  }
} finally {
  await browser.close()
  site.close()
}
if (failures.length) {
  console.error(failures.join("\n"))
  process.exit(1)
}
console.log(
  "share panel: one press makes and copies a link after a slow reply; a named person is listed at once; each kind keeps its own link; Stop asks first",
)
