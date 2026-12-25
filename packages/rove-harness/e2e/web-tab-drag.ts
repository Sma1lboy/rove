import type { Page } from "@playwright/test"
import { engine } from "./browser.ts"
import { step } from "./steps.ts"
import { openWebSite } from "./web-site.ts"

const SESSION = "T-WORK"
const TABS = 4

const site = await openWebSite(process.env.ROVE_TAB_DRAG_URL)
const failures: string[] = []
const check = (what: string, got: readonly unknown[], want: readonly unknown[]) => {
  step()
  const ok = got.join() === want.join()
  console.log(`${ok ? "✓" : "✗"} ${what}${ok ? "" : `: ${got.join()} (want ${want.join()})`}`)
  if (!ok) failures.push(what)
}

const tabs = (page: Page) => page.locator("[role='tablist'][aria-label='Browser tabs'] [data-tab]")
const order = (page: Page) => tabs(page).evaluateAll((all) => all.map((tab) => tab.getAttribute("data-tab")))
const frame = (page: Page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => done(null))))

async function middle(page: Page, at: number): Promise<{ x: number; y: number }> {
  const box = await tabs(page).nth(at).boundingBox()
  if (!box) throw new Error(`no tab ${at}`)
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}
async function lift(page: Page, at: number): Promise<{ x: number; y: number }> {
  const from = await middle(page, at)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  for (let i = 1; i <= 5; i++) await page.mouse.move(from.x + i * 2, from.y)
  await page.locator("[data-tab][data-lifted]").waitFor()
  return from
}
async function settled(page: Page): Promise<void> {
  await page.locator("[data-tab][data-lifted]").waitFor({ state: "detached" })
  await frame(page)
}

const browser = await engine.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
  page.setDefaultTimeout(10_000)
  await page.goto(`${site.origin}/demo.html?bots`)
  await page.locator(`[data-rail-body] [data-row='${SESSION}']`).click()
  const open = page.locator("button[aria-label='Browser'][aria-pressed]")
  if ((await open.getAttribute("aria-pressed")) !== "true") await open.click()
  await tabs(page).first().waitFor()
  while ((await tabs(page).count()) < TABS) await page.locator("button[aria-label='New tab']").click()
  const [a, b, c, d] = await order(page)

  await lift(page, 0)
  const far = await middle(page, 3)
  await page.mouse.move(far.x, far.y, { steps: 12 })
  await frame(page)
  await page.mouse.up()
  await settled(page)
  check("a tab dragged to the end lands at the end", await order(page), [b, c, d, a])

  await lift(page, 0)
  const end = await middle(page, 3)
  await page.evaluate(({ x, y }) => {
    for (const type of ["mousemove", "mouseup"])
      document.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, bubbles: true }))
  }, end)
  await page.mouse.up()
  await settled(page)
  check("a tab let go right after a fast move lands where it was let go", await order(page), [c, d, a, b])

  await lift(page, 3)
  const back = await middle(page, 0)
  await page.mouse.move(back.x, back.y, { steps: 12 })
  await frame(page)
  await page.keyboard.press("Escape")
  await page.mouse.up()
  await settled(page)
  check("Escape puts a dragged tab back", await order(page), [c, d, a, b])
} catch (err) {
  failures.push(err instanceof Error ? (err.message.split("\n")[0] ?? "") : String(err))
} finally {
  await browser.close()
  site.close()
}
if (failures.length > 0) {
  console.error(`${failures.length} failed:\n${failures.map((f) => `  ${f}`).join("\n")}`)
  process.exit(1)
}
console.log("tab drag: all steps passed")
