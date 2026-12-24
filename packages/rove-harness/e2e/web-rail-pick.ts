import { expect } from "@playwright/test"
import { engine } from "./browser.ts"
import { openWebSite } from "./web-site.ts"

const site = await openWebSite(process.env.ROVE_RAIL_PICK_URL)
const origin = site.origin

const browser = await engine.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1300 } })
  page.setDefaultTimeout(10_000)
  await page.goto(`${origin}/demo.html?bots`)
  const rows = page.locator("[data-rail-body] [data-row^='T-']")
  await expect(rows.nth(3)).toBeVisible()
  const bodyTop = () => page.locator("[data-rail-body]").evaluate((el) => Math.round(el.getBoundingClientRect().top))
  for (let top = await bodyTop(), still = 0; still < 3; ) {
    await page.waitForTimeout(500)
    const now = await bodyTop()
    still = now === top ? still + 1 : 0
    top = now
  }
  const scrolled = () => page.locator("[data-rail-body]").evaluate((el) => `top ${el.getBoundingClientRect().top}, scrolled ${el.scrollTop} of ${el.scrollHeight - el.clientHeight}`)
  const before = await scrolled()
  await page.evaluate(() => {
    const w = window as unknown as { moved: string[]; at: Map<string, number> }
    w.moved = []
    const read = () =>
      new Map(
        [...document.querySelectorAll("[data-rail-body] [data-row]")].map((el) => [
          el.getAttribute("data-row") ?? "",
          Math.round(el.getBoundingClientRect().top),
        ]),
      )
    w.at = read()
    const tick = () => {
      for (const [id, top] of read()) if (w.at.get(id) !== top) w.moved.push(`${id}: ${w.at.get(id)} -> ${top}`)
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  for (const mod of ["Shift", "Meta"] as const) {
    await rows.nth(0).click({ modifiers: ["Meta"] })
    await rows.nth(2).click({ modifiers: [mod] })
    await expect(page.getByRole("button", { name: /^Archive [23] sessions$/ })).toBeVisible()
    await page.waitForTimeout(300)
    await page.keyboard.press("Escape")
    await expect(page.getByRole("button", { name: /^Archive \d+ sessions$/ })).toHaveCount(0)
    await page.waitForTimeout(300)
  }
  const moved = await page.evaluate(() => (window as unknown as { moved: string[] }).moved)
  if (moved.length > 0)
    throw new Error(`rail rows moved while picking (list was ${before}; is ${await scrolled()}):\n${[...new Set(moved)].slice(0, 10).join("\n")}`)
  console.log("rail pick ok")
} finally {
  await browser.close()
  site.close()
}
