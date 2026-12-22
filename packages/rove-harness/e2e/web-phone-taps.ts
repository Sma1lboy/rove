import type { Browser } from "@playwright/test"

const ROOM = 44
const GAP = 8

export async function chatTaps(browser: Browser, origin: string): Promise<string[]> {
  const wrong: string[] = []
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  try {
    await page.goto(`${origin}/demo.html?bots`)
    await page.locator('[data-phone-tabs] [data-tab="bots"]').click()
    await page.locator("main").getByText("Alfred", { exact: true }).filter({ visible: true }).first().click()
    const box = page.locator("form textarea").filter({ visible: true })
    await box.waitFor()
    await page.locator('[data-card="draft"] [role=radio]').first().waitFor()

    for (const row of [
      '[data-tp-part="composer-toolbar"] button',
      '[data-card="steps"] [role=radio]',
      '[data-card="draft"] [role=radio]',
    ]) {
      const areas = await page.locator(row).filter({ visible: true }).evaluateAll((all) =>
        all.map((el) => {
          el.scrollIntoView({ block: "center" })
          const { x, y, width, height } = el.getBoundingClientRect()
          const [cx, cy] = [x + width / 2, y + height / 2]
          const reach = (dx: number, dy: number) => {
            let far = 0
            while (far < 200 && el.contains(document.elementFromPoint(cx + dx * (far + 0.5), cy + dy * (far + 0.5)))) far += 0.5
            return far
          }
          const [left, right, up, down] = [reach(-1, 0), reach(1, 0), reach(0, -1), reach(0, 1)]
          const top = y + (el.closest("[role=radiogroup], form")?.scrollTop ?? 0)
          return { name: el.getAttribute("aria-label") ?? el.textContent, from: cx - left, to: cx + right, tall: up + down, top }
        }),
      )
      if (areas.length < 2) wrong.push(`${row}: found ${areas.length} controls`)
      for (const [i, area] of areas.entries()) {
        const wide = area.to - area.from
        if (wide < ROOM - 1 || area.tall < ROOM - 1)
          wrong.push(`"${area.name}" in ${row} takes taps on ${wide}x${area.tall}, less than ${ROOM}`)
        const next = areas[i + 1]
        if (next && next.from > area.from && next.from - area.to < GAP - 1)
          wrong.push(`"${area.name}" and "${next.name}" in ${row} are ${next.from - area.to}px apart, less than ${GAP}`)
      }
    }

    await box.tap()
    await box.fill("Ship it")
    await page.setViewportSize({ width: 390, height: 480 })
    await page.locator("html[data-keyboard]").waitFor()
    await page.locator('form button[aria-label^="Send"]').filter({ visible: true }).tap()
    await page.waitForFunction(() => ![...document.querySelectorAll("form textarea")].some((el) => (el as HTMLTextAreaElement).value === "Ship it"), null, { timeout: 3000 })
      .catch(() => wrong.push("with the keyboard up, the first tap on Send does nothing: the button moves away under the finger"))
  } catch (err) {
    wrong.push(`chat taps: ${err instanceof Error ? err.message.split("\n")[0] : String(err)}`)
  }
  await context.close()
  return wrong
}
