import type { Browser } from "@playwright/test"

const STEP_MS = 10_000
const WIDTH = 390

export async function phoneEnds(browser: Browser, origin: string): Promise<string[]> {
  const failures: string[] = []
  const context = await browser.newContext({ viewport: { width: WIDTH, height: 844 }, hasTouch: true })
  const page = await context.newPage()
  page.setDefaultTimeout(STEP_MS)
  const lastRow = (id: string, title: string) =>
    page.evaluate(
      ([id, title]) => {
        const heading = [...document.querySelectorAll("h1")].find((el) => el.textContent === title && el.offsetParent)
        const list = heading?.closest<HTMLElement>(".overflow-y-auto")
        const bar = document.querySelector(`[data-phone-tabs]:has([data-tab="${id}"][aria-current="page"])`)
        if (!list?.lastElementChild || !bar) return null
        list.scrollTop = 0
        const content = list.lastElementChild.getBoundingClientRect().bottom - list.getBoundingClientRect().top
        list.scrollTop = list.scrollHeight
        const under = list.lastElementChild.getBoundingClientRect().bottom - bar.getBoundingClientRect().top
        return { content: Math.ceil(content), under: Math.round(under) }
      },
      [id, title] as const,
    )
  try {
    await page.goto(`${origin}/demo.html?bots`)
    for (const [id, title, late] of [
      ["more", "More", "Release board"],
      ["inbox", "Inbox", "Document idempotency keys"],
    ] as const) {
      await page.setViewportSize({ width: WIDTH, height: 844 })
      await page.locator(`[data-phone-tabs] [data-tab="${id}"]`).tap()
      await page.locator("h1", { hasText: title }).filter({ visible: true }).waitFor()
      await page.getByRole("button", { name: late }).filter({ visible: true }).first().waitFor()
      await page.waitForFunction(() =>
        document.getAnimations().every((a) => a.playState !== "running" || a.effect?.getTiming().iterations === Number.POSITIVE_INFINITY),
      )
      const content = (await lastRow(id, title))?.content
      if (!content) {
        failures.push(`${title}: no list to scroll`)
        continue
      }
      for (const spare of [8, 24, 40]) {
        await page.setViewportSize({ width: WIDTH, height: content + spare })
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
        const under = (await lastRow(id, title))?.under
        if (under === undefined || under > 0)
          failures.push(`${title}, scrolled to its end in a ${content + spare}px window: ${under}px of the last row is under the tab bar`)
      }
    }
  } finally {
    await context.close()
  }
  return failures
}
