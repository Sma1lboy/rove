import type { Browser } from "@playwright/test"
import { step } from "./steps.ts"

const STEP_MS = 10_000

export async function newPicks(browser: Browser, origin: string, shots?: string): Promise<string[]> {
  const failures: string[] = []
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, colorScheme: "light", deviceScaleFactor: 2 })
  const page = await context.newPage()
  page.setDefaultTimeout(STEP_MS)
  const fail = (text: string) => failures.push(`New session on a phone: ${text}`)
  const chip = (field: string) => page.locator(`button[data-field=${field}]`).filter({ visible: true }).first()
  const gone = () => page.waitForFunction(() => !document.querySelector("[role=option]"))
  const filled = () =>
    page.locator("[role=option]").filter({ visible: true }).evaluateAll((rows) =>
      rows.filter((row) => !/^rgba\(.*, 0\)$|^transparent$/.test(getComputedStyle(row).backgroundColor)).map((row) => row.textContent),
    )
  try {
    await page.goto(`${origin}/demo.html?bots`)
    await page.locator("[data-tab=new]").tap()
    await chip("repo").tap()
    await page.locator("[role=option]").filter({ hasText: "payments-api", visible: true }).first().tap()
    await gone()
    await chip("branch").waitFor()
    if (!(await chip("branch").locator("svg").count())) fail("the branch button has no icon")
    for (const field of ["repo", "branch"]) {
      await chip(field).tap()
      await page.locator("[role=option]").filter({ visible: true }).first().waitFor()
      await page.waitForTimeout(400)
      if (shots) await page.screenshot({ path: `${shots}/picks-${field}.png` })
      const rows = await filled()
      if (rows.length !== 1) fail(`the ${field} list marks ${rows.length} rows: ${rows.join(", ")}`)
      await page.keyboard.press("Escape")
      await gone()
      step()
    }
    await page.getByRole("button", { name: "Advanced" }).filter({ visible: true }).tap()
    await chip("later").tap()
    const time = page.getByRole("textbox", { name: "Start later" }).filter({ visible: true })
    await time.fill("yesterday")
    await time.press("Enter")
    const said = page.getByRole("alert").filter({ hasText: "That is not a time ahead", visible: true })
    await said.waitFor()
    await page.waitForTimeout(400)
    if (shots) await page.screenshot({ path: `${shots}/picks-later.png` })
    const covered = await said.evaluate((el) => {
      const { left, right, top, bottom } = el.getBoundingClientRect()
      return [left + 2, right - 2].some((x) => [top + 2, bottom - 2].some((y) => !el.contains(document.elementFromPoint(x, y))))
    })
    if (covered) fail("something covers what is wrong with the time")
    step()
  } catch (err) {
    fail(String(err).split("\n").slice(0, 4).join(" "))
  }
  await context.close()
  return failures
}
