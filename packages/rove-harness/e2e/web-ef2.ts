import { chromium } from "@playwright/test"
import { openWebSite } from "../e2e/web-site.ts"
const site = await openWebSite(undefined)
const browser = await chromium.launch()
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: "reduce" })
const page = await context.newPage()
await page.goto(`${site.origin}/demo.html?bots`)
await page.getByText("payments-api").first().waitFor()
await page.evaluate(() => sessionStorage.setItem("rove.web.selection", JSON.stringify({ taskId: "T-NIGHTLY", tabId: "tab-1" })))
await page.reload()
const t0 = Date.now()
const recent = page.getByRole("button", { name: /^Recent/ }).first()
const notice = page.getByText("Needs a decision").first()
for (let i = 0; i < 24; i++) {
  const hit = await page.evaluate(() => {
    const b = [...document.querySelectorAll("button")].find((x) => (x.getAttribute("aria-label") ?? x.textContent ?? "").startsWith("Recent"))
    if (!b) return "no Recent"
    const r = b.getBoundingClientRect()
    const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
    return `Recent ${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)} covered=${!(top && b.contains(top))} by ${top?.closest("[class]")?.className.toString().slice(0, 80)}`
  })
  const n = (await notice.count()) ? JSON.stringify(await notice.boundingBox()) : "none"
  console.log(`${Date.now() - t0}ms`, hit, "notice", n)
  if (i === 6) await page.screenshot({ path: "/tmp/kw/ef-list.png" })
  await page.waitForTimeout(500)
}
await recent.click({ timeout: 5000 }).then(() => console.log("clicked"), (e) => console.log(String(e).slice(0, 1200)))
await browser.close()
process.exit(0)
