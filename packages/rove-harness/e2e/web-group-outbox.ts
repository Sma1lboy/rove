import type { Browser } from "@playwright/test"

const STEP_MS = 10_000
const MAIN = "[data-group-chat] [data-bot]"
const THREAD = "[data-group-thread]"
const ROWS = '[data-tp-part="composer-queue"] li'

export async function groupOutbox(browser: Browser, origin: string, shots?: string): Promise<string[]> {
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
    const fail = (text: string) => failures.push(`group waiting messages on ${where}: ${text}`)
    const shot = async (step: string) => {
      if (!shots) return
      await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running")).catch(() => {})
      await page.screenshot({ path: `${shots}/outbox-${where}-${step}.png` })
    }
    const rows = (box: string) => page.locator(`${box} ${ROWS}`).allInnerTexts()
    try {
      await page.goto(`${origin}/demo.html?bots&archive&outbox`)
      const row = page.getByRole("button", { name: "Launch archive" }).filter({ visible: true }).first()
      await (phone ? row.tap() : row.click())
      const last = page.locator(`${MAIN} [data-msg="60.1"]`)
      await last.waitFor()
      const draft = page.locator(`${MAIN} textarea`).first()
      await draft.fill("half a thought")
      await page.locator(`${MAIN} ${ROWS}`).first().waitFor()
      const main = await rows(MAIN)
      if (main.length !== 1 || !main[0]?.includes("Ask QA"))
        fail(`the main box listed ${main.length} waiting, including one sent from a thread`)
      await shot("main")

      await (phone ? last.tap() : last.hover())
      const more = last.locator('[data-msg-action="more"]')
      await (phone ? more.tap() : more.click())
      const open = page.getByRole("menuitem", { name: "Thread" })
      await (phone ? open.tap() : open.click())
      await page.locator(`${THREAD} textarea`).waitFor()
      const waits = page.locator(`${THREAD} ${ROWS}`)
      if (!(await waits.first().waitFor({ timeout: 3000 }).then(() => true, () => false))) {
        fail("the thread did not show the message waiting to be sent in it")
      } else {
        const inThread = await rows(THREAD)
        if (inThread.length !== 1 || !inThread[0]?.includes("Move the freeze")) fail(`the thread listed ${inThread}`)
        await shot("thread")
        const edit = waits.first().getByRole("button", { name: "Edit" })
        await (phone ? edit.tap() : edit.click())
        await waits.first().waitFor({ state: "detached" })
        if ((await page.locator(`${THREAD} textarea`).inputValue()) !== "Move the freeze to the 8th?")
          fail("editing a waiting thread message did not put its text back in the thread box")
        await shot("edited")
      }
      if ((await draft.inputValue()) !== "half a thought") fail("the main draft changed")
      if ((await rows(MAIN)).length !== 1 && !phone) fail("the main box no longer lists exactly its own waiting message")

      await page.goto(`${origin}/demo.html?bots&archive&outbox=race`)
      await (phone ? row.tap() : row.click())
      await page.locator(`${MAIN} ${ROWS}`).nth(1).waitFor()
      await draft.fill("")
      await page.evaluate(
        ([box, list]) => {
          const edits = document.querySelectorAll<HTMLElement>(`${box} ${list} button[aria-label="Edit"]`)
          edits[0]?.click()
          edits[1]?.click()
          const field = document.querySelector<HTMLTextAreaElement>(`${box} textarea`)
          if (!field) return
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(field, "typed meanwhile")
          field.dispatchEvent(new Event("input", { bubbles: true }))
        },
        [MAIN, ROWS] as const,
      )
      await page.locator(`${MAIN} ${ROWS}`).nth(1).waitFor({ state: "detached" })
      const kept = await draft.inputValue()
      const left = await rows(MAIN)
      if (!kept.includes("Ask QA about the flaky case") || !kept.includes("typed meanwhile"))
        fail(`editing while the box was typed in left "${kept.replace(/\n/g, " / ")}"`)
      if (left.length !== 1 || !left[0]?.includes("Who owns the rollback"))
        fail(`a second edit pressed before the first came back left ${left.length} waiting`)
      await shot("race")
    } catch (err) {
      fail(String(err).split("\n")[0] ?? "failed")
    }
    await context.close()
  }
  return failures
}
