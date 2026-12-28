import type { Browser } from "@playwright/test"
import { step } from "./steps.ts"

const STEP_MS = 10_000

export async function topCorners(browser: Browser, origin: string, shots?: string): Promise<string[]> {
  const failures: string[] = []
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "light", reducedMotion: "reduce" })
  const page = await context.newPage()
  page.setDefaultTimeout(STEP_MS)
  const fail = (text: string) => failures.push(`buttons over a session: ${text}`)
  const measure = () =>
    page.evaluate(() => {
      const shown = (el: Element) => el.checkVisibility({ visibilityProperty: true })
      const box = (el: Element) => el.getBoundingClientRect()
      const term = [...document.querySelectorAll("main .term-host")].find(shown)
      const buttons = [...document.querySelectorAll("main [role=tablist] button, button:has(.tabler-icon-layout-sidebar)")].filter(shown)
      return { term: term && { top: box(term).top, height: box(term).height }, buttons: buttons.map((el) => box(el).bottom) }
    })
  const fold = () => page.locator("button:has(.tabler-icon-layout-sidebar)").filter({ visible: true }).first().click()
  try {
    await page.goto(`${origin}/demo.html?bots`)
    await page.getByRole("button", { name: "Add pagination to invoices" }).filter({ visible: true }).first().click()
    await page.locator("main .term-host").filter({ visible: true }).first().waitFor()
    const heights = new Set<number>()
    const look = async (when: string) => {
      await page.waitForTimeout(400)
      if (shots) await page.screenshot({ path: `${shots}/corners-${heights.size}-${when.replaceAll(" ", "-")}.png` })
      const { term, buttons } = await measure()
      if (!term || buttons.length < 4) return fail(`${when}, the terminal or its buttons did not show`)
      heights.add(term.height)
      const lowest = Math.max(...buttons)
      if (term.top < lowest) fail(`${when}, they cover the first ${Math.round(lowest - term.top)}px of the terminal`)
      step()
    }
    await look("as it opens")
    await fold()
    await look("sidebar folded")
    await page.getByRole("button", { name: "Files", exact: true }).filter({ visible: true }).first().click()
    await look("with Files open too")
    if (heights.size !== 1) fail(`the terminal changed height: ${[...heights].join(", ")}`)
  } catch (err) {
    fail(String(err).split("\n")[0] ?? "")
  }
  await context.close()
  return failures
}
