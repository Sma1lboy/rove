import type { Browser, Page } from "@playwright/test"
import { whereStopped } from "./browser.ts"

const STEP_MS = 10_000
const CHAT = "[data-group-chat] [data-bot]"

const seen = (page: Page, sel: string) =>
  page
    .waitForFunction(
      (sel) => {
        const el = document.querySelector(sel)
        if (!el) return false
        const box = el.getBoundingClientRect()
        const at = document.elementFromPoint(box.left + box.width / 2, box.top + 6)
        return box.top >= 0 && box.bottom <= innerHeight && !!at && el.contains(at)
      },
      sel,
      { timeout: STEP_MS },
    )
    .then(
      () => true,
      () => false,
    )

export async function groupFind(browser: Browser, origin: string, shots?: string): Promise<string[]> {
  const failures: string[] = []
  for (const phone of [false, true]) {
    const context = await browser.newContext(
      phone
        ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
        : { viewport: { width: 1440, height: 900 } },
    )
    const page = await context.newPage()
    page.setDefaultTimeout(STEP_MS)
    const where = phone ? "phone" : "desktop"
    const fail = (text: string) => failures.push(`group history on ${where}: ${text}`)
    const press = (sel: string) => (phone ? page.locator(sel).first().tap() : page.locator(sel).first().click())
    const shot = async (step: string) => {
      if (!shots) return
      await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running")).catch(() => {})
      await page.screenshot({ path: `${shots}/find-${where}-${step}.png` })
    }
    const search = async (text: string) => {
      if (!(await page.locator("[data-group-search]").filter({ visible: true }).count())) {
        if (phone) {
          await page.getByRole("button", { name: "Group actions" }).tap()
          await page.getByRole("menuitem", { name: "Search messages" }).tap()
        } else await press("[data-group-search-open]")
      }
      await page.locator("[data-group-search] input").fill(text)
      await page.locator('[data-group-search="done"]').waitFor()
    }
    try {
      await page.goto(`${origin}/demo.html?bots&archive`)
      const row = page.getByRole("button", { name: "Launch archive" }).filter({ visible: true }).first()
      await (phone ? row.tap() : row.click())
      await page.locator(`${CHAT} [data-msg="60.1"]`).waitFor()
      const draft = page.locator(`${CHAT} textarea`).first()
      await draft.fill("half a thought")

      await press(phone ? "[data-group-title]" : "[data-group-side-toggle]")
      await press("[data-board-source]")
      if (!(await seen(page, `${CHAT} [data-msg="3.1"]`))) fail("a board item's source 57 turns back did not come on screen")
      await shot("source")
      const back = page.getByRole("button", { name: "Back to where you were" })
      await (phone ? back.tap() : back.click())
      if (!(await seen(page, `${CHAT} [data-msg="60.1"]`))) fail("going back did not return to the newest message")
      if ((await draft.inputValue()) !== "half a thought") fail("the draft was lost on the way there and back")

      await search("qa-77")
      await shot("found")
      await press('[data-search-hit="20.1"]')
      if (!(await seen(page, `${CHAT} [data-msg="20.1"]`))) fail("a search hit 40 turns back did not come on screen")
      await shot("opened")

      await search("idempotent")
      const refs = await page
        .locator("[data-search-hit]")
        .evaluateAll((rows) => rows.map((row) => row.getAttribute("data-search-hit")))
      if (refs.join() !== "50.1,30.1,10.1") fail(`a word said three times listed ${refs.join() || "nothing"}`)
      await search("zebra crossing")
      if (!(await page.locator("[data-search-none]").count())) fail("a phrase nobody said was not reported as absent")
      if ((await draft.inputValue()) !== "half a thought") fail("the draft was lost while searching")
    } catch (err) {
      fail(whereStopped(err))
    }
    await context.close()
  }
  return failures
}
