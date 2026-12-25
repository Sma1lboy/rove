import { engine } from "./browser.ts"
import { step } from "./steps.ts"
import { openWebSite } from "./web-site.ts"
const site = await openWebSite(undefined)
const browser = await engine.launch()
const page = await browser.newPage({ viewport: { width: 1440, height: 1300 } })
await page.goto(`${site.origin}/demo.html?bots`)
const row = (id: string) => page.locator(`[data-rail-body] [data-row='${id}']`)
await row("B-MOMO").waitFor()
await page.waitForTimeout(4000)
for (const look of ["shown", "hidden", "shown", "hidden", "shown", "hidden"]) {
  await page.evaluate((off) => {
    for (const el of document.querySelectorAll<HTMLElement>("[data-bot-pose]")) el.style.visibility = off ? "hidden" : ""
    for (const el of document.querySelectorAll<SVGElement>("[data-bot-pose] > svg")) el.style.display = off ? "none" : ""
  }, look === "hidden")
  await page.waitForTimeout(500)
  const box = await row("B-MOMO").boundingBox()
  if (!box) throw new Error("no row")
  await page.evaluate(() => {
    const gaps: number[] = []
    let last = performance.now()
    let on = true
    const tick = () => {
      const now = performance.now()
      gaps.push(now - last)
      last = now
      if (on) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
    Reflect.set(window, "__stop", () => { on = false; return gaps })
  })
  await page.mouse.move(box.x + 60, box.y + 20)
  await page.mouse.down()
  const began = Date.now()
  let n = 0
  while (Date.now() - began < 4000) await page.mouse.move(box.x + 60, box.y + 20 - 60 * Math.abs(Math.sin(n++ / 12)))
  const gaps = ((await page.evaluate(() => (Reflect.get(window, "__stop") as () => number[])())) as number[]).slice(2).sort((a, b) => a - b)
  await page.keyboard.press("Escape")
  await page.mouse.up()
  const at = (q: number) => Math.round(gaps[Math.floor((gaps.length - 1) * q)])
  console.log(`faces ${look}: frames ${gaps.length}, median ${at(0.5)} ms, p95 ${at(0.95)} ms, worst ${at(1)} ms, moves ${n}`)
  step()
}
await browser.close()
site.close()
process.exit(0)
