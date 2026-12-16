import type { Browser, Locator, Page } from "@playwright/test"

const STEP_MS = 10_000
const SETTLE_MS = 3_000

const onTop = async (page: Page, el: Locator) =>
  page
    .waitForFunction(
      (node) => {
        const box = (node as Element).getBoundingClientRect()
        const at = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
        return !!at && (node as Element).contains(at)
      },
      await el.elementHandle(),
      { timeout: SETTLE_MS },
    )
    .then(
      () => true,
      () => false,
    )

const MSG = "[data-msg]:has([data-msg-actions])"
const words = (text: string | null) => (text ?? "").replace(/\s+/g, " ").trim()

const ENTRIES: readonly { from: string; reach: (page: Page) => Promise<string | null>; lands: string }[] = [
  {
    from: "a board item",
    reach: async (page) => {
      await page.locator("[data-group-title]").tap()
      const item = page.locator("[data-board-item]").first()
      const text = await item.locator("[aria-label]").first().getAttribute("aria-label")
      await item.locator("[data-board-hand]").tap()
      return text
    },
    lands: "[data-group-side] [data-board-item] [data-sent]",
  },
  {
    from: "a message in a thread",
    reach: async (page) => {
      await page.locator(`[data-group-chat] ${MSG}`).first().tap()
      await page.locator('[data-group-chat] [data-msg-action="more"]').first().tap()
      await page.getByRole("menuitem", { name: "Thread" }).tap()
      const row = page.locator(`[data-group-thread] ${MSG}`).first()
      const text = await row.locator(".msg-tail").innerText()
      await row.tap()
      await row.locator('[data-msg-action="more"]').tap()
      await page.getByRole("menuitem", { name: "Hand off…" }).tap()
      return text
    },
    lands: "[data-group-thread] [data-sent]",
  },
  {
    from: "a group message",
    reach: async (page) => {
      const row = page.locator(`[data-group-chat] ${MSG}`).first()
      const text = await row.locator(".msg-tail").innerText()
      await row.tap()
      await row.locator('[data-msg-action="more"]').tap()
      await page.getByRole("menuitem", { name: "Hand off…" }).tap()
      return text
    },
    lands: "[data-group-chat] [data-sent]",
  },
]

export async function groupPhone(browser: Browser, origin: string, shots?: string): Promise<string[]> {
  const failures: string[] = []
  for (const entry of ENTRIES) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
    const page = await context.newPage()
    page.setDefaultTimeout(STEP_MS)
    const fail = (text: string) => failures.push(`phone hand-off from ${entry.from}: ${text}`)
    const shot = async (step: string) => {
      if (!shots) return
      await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running")).catch(() => {})
      await page.screenshot({ path: `${shots}/${entry.from.replaceAll(" ", "-")}-${step}.png` })
    }
    try {
      await page.goto(`${origin}/demo.html?bots`)
      await page.getByRole("button", { name: "Release planning" }).filter({ visible: true }).first().tap()
      const picked = words(await entry.reach(page))
      const send = page.locator("[data-hand-off] button[type=submit]")
      await send.waitFor()
      const carried = words(await page.locator("[data-hand-text] p + p").innerText())
      await shot("dialog")
      if (!picked || !carried.startsWith(picked)) fail(`picked "${picked}" but the dialog says it sends "${carried}"`)
      if (!(await onTop(page, send)))
        fail("the dialog opened underneath the side panel, so its button cannot be tapped")
      else {
        await send.tap()
        await page.locator(entry.lands).filter({ visible: true }).first().waitFor()
        await shot("after")
      }
    } catch (err) {
      await shot("stuck")
      fail(String(err).split("\n")[0] ?? "")
    }
    await context.close()
  }
  return failures
}
