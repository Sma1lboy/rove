import { chromium } from "@playwright/test"
import { openWebSite } from "./web-site.ts"
import { chatHold } from "./web-chat-hold.ts"

const name = process.argv[2]
const site = await openWebSite()
const browser = await chromium.launch()
for (const n of [1, 2, 3]) {
  const bad = (await chatHold(browser, site.origin)).map((l) => l.slice(0, 160))
  console.log(`WALK ${JSON.stringify({ name, n, bad })}`)
}
for (const n of [1, 2, 3])
  for (const between of [true, false]) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
    await context.addInitScript(() => {
      const real = window.requestAnimationFrame.bind(window)
      const waiting: FrameRequestCallback[] = []
      Reflect.set(window, "__hold", false)
      window.requestAnimationFrame = (cb) => (Reflect.get(window, "__hold") ? waiting.push(cb) : real(cb))
      Reflect.set(window, "__free", () => {
        Reflect.set(window, "__hold", false)
        for (const cb of waiting.splice(0)) cb(performance.now())
      })
    })
    const page = await context.newPage()
    page.setDefaultTimeout(10_000)
    await page.goto(`${site.origin}/demo.html?bots&rich`)
    await page.getByRole("button", { name: "Alfred" }).filter({ visible: true }).first().click()
    const chat = page.locator('[data-tp-part="transcript"]').filter({ visible: true })
    const area = chat.locator("textarea")
    const words = chat.locator('[data-tp-part="entry"][data-role="user"]').last().locator('[data-tp-part="entry-text"] p').first()
    await words.waitFor()
    await words.evaluate((node) => {
      node.scrollIntoView({ block: "center" })
      getSelection()?.selectAllChildren(node)
    })
    const quote = page.locator("[data-quote-selection]")
    await page.locator('[data-quote-selection][data-open="true"]').waitFor()
    if (between) await page.evaluate(() => Reflect.set(window, "__hold", true))
    await quote.evaluate((el) => (el as HTMLElement).click())
    const quoted = await area.inputValue()
    if (between) {
      await area.selectText()
      await page.evaluate(() => (Reflect.get(window, "__free") as () => void)())
      await page.keyboard.press("Delete")
    } else {
      await page.waitForTimeout(100)
      await area.fill("")
    }
    await page.waitForTimeout(500)
    const left = await area.inputValue()
    const kept = await page.evaluate(() => sessionStorage.getItem("rove.web.drafts"))
    console.log(`STEP ${JSON.stringify({ name, n, between, quoted: quoted.length > 0, left: left.slice(0, 40), kept })}`)
    await context.close()
  }
await browser.close()
site.close()
process.exit(0)
