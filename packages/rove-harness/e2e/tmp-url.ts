import { mkdirSync } from "node:fs"
import * as engines from "@playwright/test"
import { openWebSite } from "./web-site.ts"
import { urlBar } from "./web-url-bar.ts"
const out = `/tmp/shots/${process.env.LABEL}`
mkdirSync(out, { recursive: true })
const site = await openWebSite(undefined)
const browser = await (process.env.ENGINE === "webkit" ? engines.webkit : engines.chromium).launch()
for (let i = 0; i < Number(process.env.ROUNDS ?? 1); i++) console.log(`RESULT ${process.env.LABEL}`, (await urlBar(browser, site.origin, out)).join(" | ") || "green")
if (process.env.LABEL) {
  for (const answer of ["hold", "live"]) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    await page.goto(`${site.origin}/demo.html?bots`)
    await page.getByText("Add retry backoff").first().click()
    await page.getByRole("button", { name: "Browser", exact: true }).filter({ visible: true }).first().click()
    const address = page.getByRole("textbox", { name: "Address" }).filter({ visible: true })
    await address.fill("https://example.com/")
    await page.evaluate((m) => { const d = Reflect.get(window, "__roveDemo"); d.put("browser.probe", { reachable: true, frameable: false }); d.load.set(m) }, answer)
    await page.addStyleTag({ content: "[data-demo-load] { display: none }" })
    await address.press("Enter")
    await page.mouse.move(700, 890)
    await page.waitForTimeout(1500)
    await page.screenshot({ path: `${out}/desktop-${answer}.png`, animations: "disabled" })
    await page.close()
  }
}
await browser.close()
process.exit(0)
