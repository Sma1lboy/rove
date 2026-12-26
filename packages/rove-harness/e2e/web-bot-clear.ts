import type { Browser, Page } from "@playwright/test"

const STEP_MS = 10_000
const FIELD = '[data-tp-part="transcript"] [data-tp-part="composer-input"]'

type Frame = { op: number; top: number; focus: boolean; same: boolean; hello: boolean; box: boolean; boxOp: number }

function watchField(field: string): void {
  const frames: Frame[] = []
  Reflect.set(window, "__clearFrames", frames)
  const first = document.querySelector(field)
  const tick = () => {
    const input = document.querySelector<HTMLElement>(field)
    const float = input?.closest('[data-tp-part="composer"]')?.parentElement
    const hello = document.querySelector('[data-tp-part="transcript"] [data-tp-part="hello"]')?.getBoundingClientRect()
    let ownOpacityBelowChat = 1
    for (let el = input; el && el.dataset.tpPart !== "transcript"; el = el.parentElement)
      ownOpacityBelowChat *= Number(getComputedStyle(el).opacity)
    frames.push({
      op: float ? Number(getComputedStyle(float).opacity) : 0,
      top: Math.round(input?.getBoundingClientRect().top ?? -1),
      focus: !!input && document.activeElement === input,
      same: input === first,
      hello: !!hello && hello.height > 0,
      box: !!input && input.getBoundingClientRect().height > 0,
      boxOp: ownOpacityBelowChat,
    })
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

const frames = async (page: Page) => (await page.evaluate(() => Reflect.get(window, "__clearFrames"))) as Frame[]

function boxMissing(seen: Frame[]): string | null {
  const bad = seen.filter((f) => f.hello && (!f.box || f.boxOp < 0.99))
  if (!seen.some((f) => f.hello)) return "the greeting never showed"
  return bad.length
    ? `the greeting showed without the message box for ${bad.length} frames (lowest opacity ${Math.min(...bad.map((f) => (f.box ? f.boxOp : 0)))})`
    : null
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
    const open = async (name: string) => {
      if (phone) await page.getByRole("button", { name: "Sessions", exact: true }).filter({ visible: true }).first().click()
      await page.getByRole("button", { name }).filter({ visible: true }).first().click()
    }
    try {
      await page.goto(`${origin}/demo.html?bots`)
      await page.getByRole("button", { name: "Yuzu" }).filter({ visible: true }).first().click()
      const field = page.locator(FIELD).first()
      await field.click()
      await page.evaluate(watchField, FIELD)
      await field.fill("/clear")
      await field.press("Enter")
      await page.waitForFunction(
        (box) => box instanceof HTMLTextAreaElement && (box.value === "" || box.value === "/clear "),
        await field.elementHandle(),
      )
      if ((await field.inputValue()) === "/clear ") await field.press("Enter")
      await page.locator('[data-tp-part="hello"]').waitFor()
      await page.waitForTimeout(1500)
      const cleared = await frames(page)
      const dim = cleared.filter((f) => f.op < 0.99)
      const tops = [...new Set(cleared.map((f) => f.top))]
      if (dim.length) fail(`the message box faded for ${dim.length} frames (lowest opacity ${Math.min(...dim.map((f) => f.op))})`)
      if (tops.length > 1) fail(`the message box moved: tops ${tops.join(", ")}`)
      if (cleared.some((f) => !f.focus)) fail("the message box lost focus")
      if (cleared.some((f) => !f.same)) fail("the message box was replaced")
      const missing = boxMissing(cleared)
      if (missing) fail(missing)

      await open("Alfred")
      await page.waitForTimeout(500)
      await page.evaluate(watchField, FIELD)
      await open("Yuzu")
      await page.locator('[data-tp-part="hello"]').waitFor()
      await page.waitForTimeout(1500)
      const back = boxMissing(await frames(page))
      if (back) fail(`coming back from another bot: ${back}`)
    } catch (err) {
      fail(err instanceof Error ? (err.message.split("\n")[0] ?? "") : String(err))
    }
    await context.close()
  }
  return failures
}
