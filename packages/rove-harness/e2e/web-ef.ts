import { chromium } from "@playwright/test"
import { openWebSite } from "../e2e/web-site.ts"
const site = await openWebSite(undefined)
const browser = await chromium.launch()
for (let i = 0; i < 4; i++) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: "reduce" })
  const page = await context.newPage()
  if (i > 1) await (await context.newCDPSession(page)).send("Emulation.setCPUThrottlingRate", { rate: 4 })
  await page.goto(`${site.origin}/demo.html?bots`)
  await page.getByText("payments-api").first().waitFor()
  await page.evaluate(() => sessionStorage.setItem("rove.web.selection", JSON.stringify({ taskId: "T-NIGHTLY", tabId: "tab-1" })))
  const kept = await page.evaluate(() => sessionStorage.getItem("rove.web.selection"))
  await page.reload()
  const t0 = Date.now()
  const at = () => `${Date.now() - t0}ms`
  try {
    await page.getByRole("button", { name: /^Recent/ }).first().click({ timeout: 5000 })
    console.log(i, "recent clicked", at())
    await page.locator("[data-engine-failure]").filter({ visible: true }).first().waitFor({ timeout: 5000 })
    console.log(i, "ok", at())
  } catch (err) {
    console.log(i, "FAIL", at(), String(err).slice(0, 1500))
  }
  console.log(i, kept, await page.evaluate(() => sessionStorage.getItem("rove.web.selection")), "buttons:", (await page.getByRole("button", { name: /^Recent/ }).allInnerTexts()).join("|"))
  await page.screenshot({ path: `/tmp/kw/ef-${i}.png` })
  await context.close()
}
await browser.close()
await site.close?.()
process.exit(0)
