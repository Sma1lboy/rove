import type { Browser, Locator, Page } from "@playwright/test"

const ROOM = 44
const GAP = 8
const BAR = '[data-tp-part="composer-toolbar"] button'

async function tight(rows: Locator, least: number, what: string): Promise<string[]> {
  const areas = await rows.filter({ visible: true }).evaluateAll((all) =>
    all.map((el) => {
      el.scrollIntoView({ block: "center" })
      const { x, y, width, height } = el.getBoundingClientRect()
      const [cx, cy] = [x + width / 2, y + height / 2]
      const reach = (dx: number, dy: number) => {
        let far = 0
        while (far < 200 && el.contains(document.elementFromPoint(cx + dx * (far + 0.5), cy + dy * (far + 0.5)))) far += 0.5
        return far
      }
      const home = el.closest("[role=radiogroup], [role=tablist], [data-tp-part=composer-toolbar]")?.getBoundingClientRect().top ?? 0
      return {
        name: el.getAttribute("aria-label") || el.getAttribute("title") || el.textContent,
        left: cx - reach(-1, 0),
        right: cx + reach(1, 0),
        top: cy - reach(0, -1) - home,
        bottom: cy + reach(0, 1) - home,
        group: [...document.querySelectorAll("[role=radiogroup], [role=tablist]")].indexOf(el.closest("[role=radiogroup], [role=tablist]") as Element),
      }
    }),
  )
  const wrong = areas.length < least ? [`${what}: found ${areas.length} controls, expected ${least}`] : []
  for (const [i, a] of areas.entries()) {
    const [wide, tall] = [a.right - a.left, a.bottom - a.top]
    if (wide < ROOM - 1 || tall < ROOM - 1) wrong.push(`${what}: "${a.name}" takes taps on ${wide}x${tall}, less than ${ROOM}`)
    for (const b of areas.slice(i + 1)) {
      if (a.group !== b.group) continue
      const apart = Math.max(b.left - a.right, a.left - b.right, b.top - a.bottom, a.top - b.bottom)
      if (apart < GAP - 1) wrong.push(`${what}: "${a.name}" and "${b.name}" are ${apart}px apart, less than ${GAP}`)
    }
  }
  return wrong
}

const open = async (page: Page, name: string) => {
  await page.locator('[data-phone-tabs] [data-tab="bots"]').click()
  await page.locator("main").getByText(name, { exact: true }).filter({ visible: true }).first().click()
  const box = page.locator("form textarea").filter({ visible: true })
  await box.waitFor()
  return box
}

export async function chatTaps(browser: Browser, origin: string, shots?: string): Promise<string[]> {
  const wrong: string[] = []
  for (const width of [390, 360, 320]) {
    const context = await browser.newContext({ viewport: { width, height: 1200 }, hasTouch: true, isMobile: true })
    const page = await context.newPage()
    page.setDefaultTimeout(10_000)
    const shot = async (name: string) => {
      if (shots) await page.screenshot({ path: `${shots}/${name}-${width}.png` })
    }
    try {
      await page.goto(`${origin}/demo.html?bots`)
      const box = await open(page, "Alfred")
      await page.locator('[data-card="draft"] [role=radio]').first().waitFor()
      await page.evaluate(() =>
        Reflect.get(window, "__roveDemo").push("live.update", {
          taskId: "B-ALFRED",
          tabId: "tab-1",
          live: { text: "", settled: "", working: true, tool: null, ask: null, error: null, compacting: false, mode: "default" },
        }),
      )
      await page.locator('[data-tp-part^="composer-mode"]').filter({ visible: true }).waitFor()
      wrong.push(...(await tight(page.locator('[data-card="steps"] [role=radio]'), 2, `steps at ${width}`)))
      await shot("steps")
      wrong.push(...(await tight(page.locator("[role=tab]"), 5, `question numbers at ${width}`)))
      wrong.push(...(await tight(page.locator('[data-card="draft"] [role=radio]'), 2, `versions at ${width}`)))
      await box.fill("Ship it")
      wrong.push(...(await tight(page.locator(BAR), 6, `bar at ${width}`)))
      await shot("bar")

      if (width === 390) {
        await box.tap()
        await page.setViewportSize({ width, height: 480 })
        await page.locator("html[data-keyboard]").waitFor()
        await page.locator('form button[aria-label^="Send"]').filter({ visible: true }).tap()
        const sent = await box.evaluate(async (el) => {
          const until = Date.now() + 3000
          while ((el as HTMLTextAreaElement).value !== "" && Date.now() < until) await new Promise((r) => setTimeout(r, 50))
          return (el as HTMLTextAreaElement).value === ""
        })
        if (!sent) wrong.push("with the keyboard up, the first tap on Send does nothing: the button moves away under the finger")
        await box.blur()
        await page.locator("html:not([data-keyboard])").waitFor()
        await page.setViewportSize({ width, height: 1200 })
      }

      await page.evaluate(() => {
        localStorage.clear()
        sessionStorage.clear()
      })
      await page.reload()
      await open(page, "Release planning")
      wrong.push(...(await tight(page.locator(BAR), 3, `group bar at ${width}`)))
      await shot("group")
    } catch (err) {
      wrong.push(`chat taps at ${width}: ${err instanceof Error ? err.message.split("\n")[0] : String(err)}`)
    }
    await context.close()
  }
  return wrong
}
