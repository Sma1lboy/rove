import type { Browser, Locator } from "@playwright/test"
import { dumpingNow, saidWhy } from "./crash/why-stuck.ts"

const STEP_MS = 10_000
const ROUNDS = 2

export const placeOnLeaving = (thread: Locator) =>
  thread.evaluate((el) =>
    document.addEventListener(
      "click",
      () => {
        const top = el.getBoundingClientRect().top
        const row = [...el.querySelectorAll("[data-index]")].find((one) => one.getBoundingClientRect().bottom > top + 1)
        const at = Math.round((row?.getBoundingClientRect().top ?? 0) - top)
        Reflect.set(window, "__left", { index: row?.getAttribute("data-index") ?? "", at })
      },
      { capture: true, once: true },
    ),
  )

export async function chatFold(browser: Browser, origin: string): Promise<string[]> {
  const failures: string[] = []
  for (const width of [1440, 390]) {
    const phone = width < 560
    const moved: number[] = []
    for (let round = 0; round < ROUNDS; round++) {
      const context = await browser.newContext({ viewport: { width, height: phone ? 844 : 900 }, hasTouch: phone })
      const page = await context.newPage()
      page.setDefaultTimeout(STEP_MS)
      const dumping = dumpingNow()
      const thread = page.locator('[data-tp-part="transcript-thread"]').filter({ visible: true })
      const open = (row: string) => page.getByRole("button", { name: row }).filter({ visible: true }).first().click()
      const list = () =>
        page.getByRole("button", { name: "Sessions", exact: true }).filter({ visible: true }).first().click()
      const painted = () =>
        page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
      try {
        await page.goto(`${origin}/demo.html?bots&long`)
        await page.getByText("payments-api").first().waitFor()
        await open("Yuzu")
        await page.waitForFunction(() => {
          const el = document.querySelector('[data-tp-part="transcript-thread"]')
          return !!el && el.scrollHeight >= el.clientHeight * 2
        })
        await thread.evaluate((el) => el.scrollTo(0, el.scrollHeight - el.clientHeight - 500))
        await painted()
        await thread.evaluate(async (el) => {
          const top = el.getBoundingClientRect().top
          const all = [...el.querySelectorAll<HTMLElement>('[data-tp-part="tools-summary"]')]
          ;(el as HTMLElement).style.setProperty("overflow-anchor", "none")
          const summary = all.find((one) => one.getBoundingClientRect().top > top)
          await new Promise(requestAnimationFrame)
          await new Promise((next) => setTimeout(next, 0))
          const past = (summary?.getBoundingClientRect().bottom ?? 0) - top + 10
          summary?.click()
          el.scrollBy(0, past)
        })
        await thread.locator('details[data-tp-part="tools-fold"][open]').first().waitFor()
        await painted()
        await page.waitForTimeout(200)
        await placeOnLeaving(thread)
        if (phone) await list()
        await open("Alfred")
        await page.getByText("退款回调的测试").first().waitFor()
        if (phone) await list()
        await open("Yuzu")
        await thread.locator('[data-tp-part="entry"]').first().waitFor()
        await painted()
        moved.push(
          await thread.evaluate((el) => {
            const left = Reflect.get(window, "__left") as { index: string; at: number }
            const row = el.querySelector(`[data-index="${left.index}"]`)
            if (!row) return 9999
            return Math.round(row.getBoundingClientRect().top - el.getBoundingClientRect().top - left.at)
          }),
        )
      } catch (err) {
        const why = `left a chat right after unfolding at ${width}: stopped at ${(await saidWhy(err, browser, dumping)).slice(0, 900)}`
        console.log(`✗ ${why}`)
        failures.push(why)
      }
      await context.close()
    }
    console.log(`left right after unfolding at ${width}: came back ${moved.join(", ")}px off`)
    if (moved.some((px) => Math.abs(px) > 2))
      failures.push(`left a chat right after unfolding at ${width}: the message being read moved ${moved.join(", ")}px`)
  }
  return failures
}
