import type { Browser } from "@playwright/test"

const STEP_MS = 10_000
const FIELD = '[data-tp-part="transcript"] [data-tp-part="composer-input"]'

type Frame = { op: number; top: number; focus: boolean; same: boolean }

function watchField(field: string): void {
  const frames: Frame[] = []
  Reflect.set(window, "__clearFrames", frames)
  const first = document.querySelector(field)
  const tick = () => {
    const input = document.querySelector(field)
    const float = input?.closest('[data-tp-part="composer"]')?.parentElement
    frames.push({
      op: float ? Number(getComputedStyle(float).opacity) : 0,
      top: Math.round(input?.getBoundingClientRect().top ?? -1),
      focus: !!input && document.activeElement === input,
      same: input === first,
    })
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

export async function botClear(browser: Browser, origin: string): Promise<string[]> {
  const failures: string[] = []
  for (const width of [1440, 390]) {
    const phone = width < 560
    const context = await browser.newContext({
      viewport: { width, height: phone ? 844 : 900 },
      hasTouch: phone,
    })
    const page = await context.newPage()
    page.setDefaultTimeout(STEP_MS)
    const fail = (what: string) => failures.push(`bot /clear at ${width}: ${what}`)
    try {
      await page.goto(`${origin}/demo.html?bots`)
      await page.getByRole("button", { name: "Yuzu" }).filter({ visible: true }).first().click()
      const field = page.locator(FIELD).first()
      await field.click()
      await page.evaluate(watchField, FIELD)
      await field.fill("/clear")
      await field.press("Enter")
      if (await field.inputValue()) await field.press("Enter")
      await page.locator('[data-tp-part="hello"]').waitFor()
      await page.waitForTimeout(1500)
      const frames = (await page.evaluate(() => Reflect.get(window, "__clearFrames"))) as Frame[]
      const dim = frames.filter((f) => f.op < 0.99)
      const tops = [...new Set(frames.map((f) => f.top))]
      if (dim.length) fail(`the message box faded for ${dim.length} frames (lowest opacity ${Math.min(...dim.map((f) => f.op))})`)
      if (tops.length > 1) fail(`the message box moved: tops ${tops.join(", ")}`)
      if (frames.some((f) => !f.focus)) fail("the message box lost focus")
      if (frames.some((f) => !f.same)) fail("the message box was replaced")
    } catch (err) {
      fail(err instanceof Error ? (err.message.split("\n")[0] ?? "") : String(err))
    }
    await context.close()
  }
  return failures
}
