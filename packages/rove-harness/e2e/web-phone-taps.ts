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

const settled = async (page: Page) => {
  const box = page.locator("form textarea").filter({ visible: true })
  await box.waitFor()
  await page.waitForFunction(() => {
    const moving = document.getAnimations().some((a) => a.playState === "running" && a.effect?.getComputedTiming().endTime !== Infinity)
    const at = document.querySelector('[data-tp-part="composer-toolbar"]')?.getBoundingClientRect()
    return !moving && !!at && at.left >= 0 && at.right <= innerWidth
  })
  return box
}

export async function chatTaps(browser: Browser, origin: string, shots?: string): Promise<string[]> {
  const wrong: string[] = []
  const visit = async (what: string, width: number, query: string, body: (page: Page) => Promise<void>) => {
    const context = await browser.newContext({ viewport: { width, height: 1200 }, hasTouch: true, isMobile: true })
    const page = await context.newPage()
    page.setDefaultTimeout(10_000)
    try {
      await page.goto(`${origin}/demo.html?${query}`)
      await body(page)
    } catch (err) {
      wrong.push(`${what} at ${width}: ${err instanceof Error ? err.message.split("\n")[0] : String(err)}`)
    }
    if (shots) await page.screenshot({ path: `${shots}/${what}-${width}.png` })
    await context.close()
  }
  await visit("bot name", 280, "bots", async (page) => {
    await page.locator('[data-phone-tabs] [data-tab="bots"]').click()
    const name = page.locator("main strong").getByText("Alfred", { exact: true }).filter({ visible: true })
    const state = page.locator("main").getByRole("button", { name: "Waiting for you", exact: true }).filter({ visible: true })
    const [a, b] = [await name.boundingBox(), await state.boundingBox()]
    if (!a || !b || b.y < a.y + a.height / 2) throw new Error("the state is not on a line under the name, so tapping the name proves nothing")
    await name.tap()
    await page.locator("form textarea").filter({ visible: true }).waitFor()
  })
  for (const width of [390, 360, 320]) {
    await visit("bot", width, "bots", async (page) => {
      await page.locator('[data-phone-tabs] [data-tab="bots"]').click()
      await page.locator("main").getByText("Alfred", { exact: true }).filter({ visible: true }).first().click()
      const box = await settled(page)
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
      wrong.push(...(await tight(page.locator("[role=tab]"), 5, `question numbers at ${width}`)))
      wrong.push(...(await tight(page.locator('[data-card="draft"] [role=radio]'), 2, `versions at ${width}`)))
      await box.fill("Ship it")
      wrong.push(...(await tight(page.locator(BAR), 6, `bar at ${width}`)))
    })
    await visit("group", width, "bots&rich", async (page) => {
      await page.getByRole("button", { name: "Release planning" }).filter({ visible: true }).first().click()
      await settled(page)
      wrong.push(...(await tight(page.locator(BAR), 3, `group bar at ${width}`)))
    })
  }
  await visit("attempts", 390, "bots", async (page) => {
    await page.getByText("payments-api").first().waitFor()
    await page.evaluate(() => {
      const demo = Reflect.get(window, "__roveDemo")
      const sub = structuredClone(demo.answer("tasks.subscribe"))
      const list = sub.tasks as { id: string; groupId?: string; groupTitle?: string }[]
      for (const id of ["T-WAIT", "T-LAND"]) {
        const row = list.find((task) => task.id === id)
        if (row) {
          row.groupId = "round-demo"
          row.groupTitle = "Retry the refund path"
        }
      }
      demo.put("tasks.subscribe", sub)
      demo.push("tasks", sub)
    })
    await page.locator('[data-phone-tabs] [data-tab="sessions"]').click()
    const round = page.locator('[data-row^="round:"]').first()
    await round.click()
    await page.getByText("Verify refund webhook signatures").first().click()
    const strip = page.locator('nav[aria-label="Compare attempts"]')
    await strip.waitFor()
    await page.waitForFunction(() =>
      document
        .getAnimations()
        .every((a) => a.playState !== "running" || a.effect?.getComputedTiming().endTime === Infinity),
    )
    const buttons = () => tight(strip.locator("button"), 3, "attempts at 390")
    let now = await buttons()
    if (now.length) console.log(`  measured before the page stood still: ${now.join("; ")}`)
    for (let i = 0; now.length && i < 20; i++) {
      await page.waitForTimeout(100)
      now = await buttons()
    }
    wrong.push(...now)
  })
  await visit("send", 390, "bots", async (page) => {
    await page.locator('[data-phone-tabs] [data-tab="bots"]').click()
    await page.locator("main").getByText("Alfred", { exact: true }).filter({ visible: true }).first().click()
    const box = await settled(page)
    await box.tap()
    await box.fill("Ship it")
    await page.setViewportSize({ width: 390, height: 480 })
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
  })
  return wrong
}
