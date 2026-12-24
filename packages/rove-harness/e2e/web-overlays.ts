import { engine } from "./browser.ts"
import { openWebSite } from "./web-site.ts"

const site = await openWebSite(process.env.ROVE_OVERLAYS_URL)
const browser = await engine.launch()
const cases: [string, string, string][] = [
  ["bots", "/demo.html?bots", ""],
  ["bots, no animation", "/demo.html?bots", "*,*::before,*::after{animation:none!important}"],
  ["bots, no canvas", "/demo.html?bots", "canvas{display:none!important}"],
  ["bots, no blur", "/demo.html?bots", "*,*::before,*::after{backdrop-filter:none!important;filter:none!important}"],
  ["sessions", "/demo.html", ""],
]
for (const [name, path, css] of cases) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  const start = Date.now()
  await page.goto(site.origin + path)
  const loaded = Date.now() - start
  if (css) await page.addStyleTag({ content: css })
  await page.getByText(path.includes("bots") ? "Alfred" : "payments-api").filter({ visible: true }).first().waitFor()
  for (let round = 0; round < 3; round++) {
    const seen = await page.evaluate(async () => {
      const gaps: number[] = []
      let last = performance.now()
      const end = last + 3000
      while (last < end) {
        await new Promise(requestAnimationFrame)
        const now = performance.now()
        gaps.push(now - last)
        last = now
      }
      const running = document.getAnimations().map((a) => (a as CSSAnimation).animationName ?? "transition")
      return { frames: gaps.length, longest: Math.round(Math.max(...gaps)), running: [...new Set(running)].join(" "), count: running.length }
    })
    console.log(`FPS ${name} loaded ${loaded} ms, 3 s: ${JSON.stringify(seen)}`)
  }
  await context.close()
}
await browser.close()
site.close()
process.exit(1)
