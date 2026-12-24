import { chromium } from "@playwright/test"
import { openWebSite } from "./web-site.ts"

const name = process.argv[2]
const site = await openWebSite()
const browser = await chromium.launch()
for (const phone of [true, false])
  for (const settle of [0, 4000])
    for (const how of ["find", "into view"])
      for (const n of [1, 2, 3, 4, 5]) {
        const context = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } : { viewport: { width: 1440, height: 900 } })
        const page = await context.newPage()
        page.setDefaultTimeout(10_000)
        try {
          await page.goto(`${site.origin}/demo.html?bots&rich`)
          await page.getByRole("button", { name: "Alfred" }).filter({ visible: true }).first().click()
          const chat = page.locator('[data-tp-part="transcript"]').filter({ visible: true })
          const words = chat.locator('[data-tp-part="entry"][data-role="user"]').last().locator('[data-tp-part="entry-text"] p').first()
          await words.waitFor()
          await page.waitForTimeout(settle)
          const thread = chat.locator('[data-tp-part="transcript-thread"]')
          const at = () => thread.evaluate((el) => `${Math.round(el.scrollTop)}/${el.scrollHeight - el.clientHeight}`)
          const before = await at()
          const found = await words.evaluate((node, how) => {
            if (how === "find") return (window as unknown as { find(t: string, c: boolean, back: boolean, wrap: boolean): boolean }).find(node.textContent!.trim(), false, true, true)
            node.scrollIntoView({ block: "center" })
            return true
          }, how)
          await page.waitForTimeout(800)
          const box = await words.evaluate((el) => Math.round(el.getBoundingClientRect().top))
          console.log(`FIND ${JSON.stringify({ name, phone, settle, how, n, found, before, after: await at(), top: box, picked: await page.evaluate(() => getSelection()?.toString().slice(0, 30)), onScreen: box > 0 && box < 900 })}`)
        } catch (err) {
          console.log(`BAD ${name} ${phone} ${settle} ${how} ${String(err).split("\n")[0]}`)
        }
        await context.close()
      }
await browser.close()
site.close()
process.exit(0)
