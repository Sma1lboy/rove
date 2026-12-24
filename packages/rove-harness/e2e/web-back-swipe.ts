import type { Browser, Page } from "@playwright/test"

const STEP_MS = 5_000
const WIDTH = 390
const Y = 420

interface Finger {
  readonly x: number
  readonly y: number
  readonly id: number
}

const at = (x: number, id = 0, y = Y): Finger => ({ x, y, id })
const frame = (page: Page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(done)))

async function touches(page: Page) {
  const cdp = await page.context().newCDPSession(page)
  return async (type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel", ...touchPoints: Finger[]) => {
    await cdp.send("Input.dispatchTouchEvent", { type, touchPoints })
    await frame(page)
  }
}
type Touch = Awaited<ReturnType<typeof touches>>

const PLACES: readonly { name: string; panel: string; open: (page: Page) => Promise<void> }[] = [
  {
    name: "a bot's chat",
    panel: ".app > main",
    open: async (page) => {
      await page.getByRole("button", { name: "Yuzu" }).filter({ visible: true }).first().tap()
      await page.locator("[data-bot-head]").filter({ visible: true }).waitFor()
    },
  },
  {
    name: "a Settings section",
    panel: "[data-back-panel]:not(dialog)",
    open: async (page) => {
      await page.locator('[data-phone-tabs] [data-tab="more"]').tap()
      await page.getByRole("button", { name: "Settings" }).filter({ visible: true }).first().tap()
      await page.locator('dialog [data-section="appearance"]').tap()
      await page.locator("[data-back-panel]:not(dialog)").waitFor()
    },
  },
]

const left = (page: Page, panel: string) =>
  page.evaluate((css) => document.querySelector(css)?.getBoundingClientRect().left ?? null, panel)

const rests = (page: Page, panel: string) =>
  page
    .waitForFunction(
      (css) => {
        const el = document.querySelector<HTMLElement>(css)
        return !!el && el.getBoundingClientRect().left === 0 && !el.style.getPropertyValue("--back-x")
      },
      panel,
      { timeout: 2_000 },
    )
    .then(
      () => true,
      () => false,
    )

const addTarget = (page: Page, panel: string) =>
  page.evaluate(
    ([css, y]) => {
      const el = document.createElement("div")
      el.dataset.pressed = ""
      el.style.cssText = `position:absolute;z-index:99;left:70px;top:${y - 30}px;width:60px;height:60px`
      document.querySelector(css)?.append(el)
    },
    [panel, Y] as const,
  )
const removePressed = (page: Page) => page.evaluate(() => document.querySelector("[data-pressed]")?.remove())

const BREAKS: readonly { name: string; run: (page: Page, touch: Touch) => Promise<void> }[] = [
  {
    name: "the pressed node is removed",
    run: async (page, touch) => {
      await removePressed(page)
      await touch("touchMove", at(170))
      await touch("touchEnd")
    },
  },
  {
    name: "the pressed node is removed and the touch is canceled",
    run: async (page, touch) => {
      await removePressed(page)
      await touch("touchCancel")
    },
  },
  {
    name: "a second finger lands",
    run: async (_, touch) => {
      await touch("touchStart", at(170), at(250, 1, 500))
      await touch("touchEnd", at(170))
      await touch("touchEnd")
    },
  },
]

async function drag(page: Page, touch: Touch, to: number) {
  await touch("touchStart", at(100))
  for (let x = 115; x <= to; x += 15) await touch("touchMove", at(x))
}

export async function backSwipe(browser: Browser, origin: string, shots?: string): Promise<string[]> {
  const failures: string[] = []
  for (const place of PLACES)
    for (const broken of BREAKS) {
      const context = await browser.newContext({
        viewport: { width: WIDTH, height: 844 },
        hasTouch: true,
        isMobile: true,
      })
      const page = await context.newPage()
      page.setDefaultTimeout(STEP_MS)
      const fail = (text: string) => failures.push(`swipe back from ${place.name}, ${broken.name}: ${text}`)
      try {
        await page.goto(`${origin}/demo.html?bots`)
        await place.open(page)
        await page.waitForFunction((css) => document.querySelector(css)?.getBoundingClientRect().left === 0, place.panel)
        await addTarget(page, place.panel)
        const touch = await touches(page)
        await drag(page, touch, 160)
        await page.waitForTimeout(300)
        if ((await left(page, place.panel)) !== 60) fail(`the panel is at ${await left(page, place.panel)}, not under the finger`)
        await broken.run(page, touch)
        if (!(await rests(page, place.panel))) fail(`the panel stopped at ${await left(page, place.panel)}px`)
        if (shots) await page.screenshot({ path: `${shots}/${`${place.name} ${broken.name}`.replaceAll(/\W+/g, "-")}.png` })
        await drag(page, touch, 340)
        await touch("touchEnd")
        const gone = await page
          .waitForFunction(
            (css) => {
              const box = document.querySelector(css)?.getBoundingClientRect()
              return !box?.width || box.left >= innerWidth
            },
            place.panel,
            { timeout: 2_000 },
          )
          .then(
            () => true,
            () => false,
          )
        if (!gone) fail("the next swipe did not go back")
      } catch (err) {
        fail(String(err).split("\n")[0] ?? "")
      }
      await context.close()
    }
  return failures
}
