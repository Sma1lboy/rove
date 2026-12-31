import { type Browser, type Page, chromium } from "@playwright/test"
import { engine, whereStopped } from "./browser.ts"
import { step } from "./steps.ts"
import { openWebSite } from "./web-site.ts"

const SESSION = "T-WORK"
const site = await openWebSite(process.env.ROVE_GRIPS_URL)
const failures: string[] = []
const check = (what: string, ok: boolean, detail: unknown = "") => {
  step()
  console.log(`${ok ? "✓" : "✗"} ${what}${ok ? "" : ` ${JSON.stringify(detail).slice(0, 900)}`}`)
  if (!ok) failures.push(what)
}
const row = (page: Page, id: string) => page.locator(`[data-rail-body] [data-row='${id}']`)
const railWidth = async (page: Page) => (await page.locator("nav[data-tp-region='rail']").boundingBox())?.width ?? 0
const places = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("nav[data-tp-region='rail'], [data-block-body]")]
      .map((one) => one.getBoundingClientRect())
      .map((at) => `${at.left},${at.right}`)
      .join(" "),
  )
const settled = async (page: Page) => {
  let last = ""
  for (let now = await places(page); now !== last; now = await places(page)) {
    last = now
    await page.waitForTimeout(100)
  }
  return railWidth(page)
}

const arrived = (page: Page) =>
  page.waitForFunction(() => [...document.querySelectorAll("[data-block-of]")].every((one) => ["none", "0px"].includes(getComputedStyle(one).translate)))

const railReach = (page: Page) =>
  page.evaluate(() => {
    const line = document.querySelector("nav[data-tp-region='rail']")?.getBoundingClientRect().right ?? 0
    const grips = (x: number, y: number) => {
      const under = document.elementFromPoint(x, y)
      return !!under?.closest("[data-grip]") && getComputedStyle(under).cursor === "col-resize"
    }
    const missed: string[] = []
    const spans = [3, 20, 45, innerHeight * 0.3, innerHeight * 0.6, innerHeight - 20, innerHeight - 4].map((y) => {
      const on: number[] = []
      for (let x = line - 20; x <= line + 30; x++) if (grips(x, y)) on.push(x - line)
      if (on.length !== ((on.at(-1) ?? 0) - (on[0] ?? 0)) + 1) missed.push(`a hole at y ${Math.round(y)}`)
      return [on[0] ?? 0, on.at(-1) ?? 0] as const
    })
    const rows = [...document.querySelectorAll("[data-rail-body] [data-row]")].map((one) => one.getBoundingClientRect().right)
    const cards = [...document.querySelectorAll("[data-block-body]:not([aria-hidden])")]
      .map((one) => one.getBoundingClientRect())
      .filter((at) => at.width > 0)
    return {
      from: Math.max(...spans.map((one) => one[0])),
      to: Math.min(...spans.map((one) => one[1])),
      most: Math.max(...spans.map((one) => one[1])),
      row: Math.max(...rows) - line,
      card: cards.length ? Math.min(...cards.map((at) => at.left)) - line : null,
      missed,
    }
  })

async function reach(page: Page, where: string, gap: number) {
  await settled(page)
  const at = await railReach(page)
  check(
    `${where}: the sidebar's grip takes the pointer from inside the line to the edge beside it, at every height`,
    at.missed.length === 0 && at.from <= -3 && at.to >= gap + 1 && (at.card === null || at.card === gap),
    at,
  )
  check(`${where}: and stays off the rows and what is beside it`, at.from >= at.row && at.most <= gap + 3, at)
}

const between = (page: Page) =>
  page.evaluate(() => {
    const grip = document.querySelector("[data-block-divider='row']")?.getBoundingClientRect()
    const cards = [...document.querySelectorAll("[data-block-body]:not([aria-hidden])")]
      .map((one) => one.getBoundingClientRect())
      .sort((a, b) => a.left - b.left)
    const [left, right] = cards
    if (!grip || !left || !right) return null
    const y = left.top + left.height / 2
    const takes = (x: number) => !!document.elementFromPoint(x, y)?.closest("[data-block-divider]")
    return { left: takes(left.right - 1), bar: takes(left.right - 2), right: takes(right.left + 1), width: left.width, x: left.right + 4, y }
  })

const RAIL_LINE = ".app > [data-grip]"
const BLOCK_LINE = "[data-block-divider='row']"
const LEVEL_LINE = "[data-block-divider='col']"
const PIN_LINE = "[data-pinned-space] [data-grip]"

const drawn = (page: Page, sel: string) =>
  page.evaluate((sel) => {
    const grip = document.querySelector<HTMLElement>(sel)
    if (!grip) return null
    const at = grip.getBoundingClientRect()
    const line = getComputedStyle(grip, "::after")
    const px = (value: string) => Math.round(Number.parseFloat(value) * 10) / 10
    const upright = getComputedStyle(grip).cursor === "col-resize"
    const [left, top, width, height] = [px(line.left), px(line.top), px(line.width), px(line.height)]
    const box = { left: at.left + left, top: at.top + top, width, height }
    const cards = [...document.querySelectorAll("[data-block-body]:not([aria-hidden]), [data-block-head], nav[data-tp-region='rail'], main > [data-group-chat], [data-pinned-space]")]
      .map((one) => one.getBoundingClientRect())
      .filter((one) => one.width > 0)
    const near = (value: number, all: number[]) => Math.min(...all.map((one) => value - one).filter((one) => one >= 0))
    const [start, end] = upright ? [box.left, box.left + width] : [box.top, box.top + height]
    return {
      before: near(start, cards.map((one) => (upright ? one.right : one.bottom))),
      after: near(-end, cards.map((one) => -(upright ? one.left : one.top))),
      ends: upright ? [box.top, box.top + height] : [box.left, box.left + width],
      look: [upright ? width : height, line.backgroundColor, line.opacity, line.borderRadius, line.transitionDuration, line.transitionDelay].join(" "),
    }
  }, sel)

async function lit(page: Page, sel: string) {
  const box = await page.locator(sel).first().boundingBox()
  if (!box) throw new Error(`no ${sel}`)
  const level = box.width > box.height
  const [x, y] = [box.x + (level ? 300 : box.width / 2), box.y + (level ? box.height / 2 : box.height - 200)]
  await page.mouse.move(x, y)
  await page
    .waitForFunction((one) => [...document.querySelectorAll(one)].slice(0, 1).every((grip) => getComputedStyle(grip, "::after").opacity === "1"), sel, { timeout: 5_000 })
    .catch(() => {})
  const hover = await drawn(page, sel)
  await page.mouse.down()
  await page.mouse.move(x + (level ? 0 : 5), y + (level ? 5 : 0), { steps: 3 })
  await page.waitForTimeout(250)
  const held = await drawn(page, sel)
  await page.keyboard.press("Escape")
  await page.mouse.up()
  await page.mouse.move(x + 200, y)
  await page.locator(sel).first().focus()
  await page.keyboard.press("Shift")
  await page.waitForTimeout(250)
  const focus = await drawn(page, sel)
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await settled(page)
  return { hover, held, focus }
}
type Lit = Awaited<ReturnType<typeof lit>>
const looks = (one: Lit) => [one.hover?.look, one.held?.look, one.focus?.look].join(" | ")
const centred = (one: Lit) => Math.abs((one.hover?.before ?? 0) - (one.hover?.after ?? 99)) <= 0.5

async function drag(page: Page, fromX: number, y: number, by: number, steps: number) {
  await page.mouse.move(fromX, y)
  await page.mouse.down()
  await page.mouse.move(fromX + by, y, { steps })
  await page.mouse.up()
  return settled(page)
}

async function family(browser: Browser) {
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } })
  await context.addInitScript(
    ([session]) => {
      if (window === window.top)
        localStorage.setItem("rove.web.pinnedSpaces", JSON.stringify({ [session]: { space: "local.release-board/board", height: 200 } }))
    },
    [SESSION] as const,
  )
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  await page.goto(`${site.origin}/demo.html?bots`)
  await row(page, SESSION).click()
  await page.locator(PIN_LINE).waitFor()
  await page.locator("[data-block-launch='files']").first().click()
  await page.locator("[data-blocks='2']").waitFor()
  await settled(page)
  const rail = await lit(page, RAIL_LINE)
  const block = await lit(page, BLOCK_LINE)
  const pin = await lit(page, PIN_LINE)
  check("under a pinned space the sidebar's line is still as long as the one between the blocks", JSON.stringify(rail.hover?.ends) === JSON.stringify(block.hover?.ends), { rail, block })
  await page.locator("[data-block-add]").first().click()
  await page.getByRole("menuitem", { name: "New web page", exact: true }).click()
  await page.locator("[data-block-tab^='page:']").first().click({ button: "right" })
  await page.getByRole("menuitem", { name: "Split down", exact: true }).click()
  await page.locator(LEVEL_LINE).waitFor()
  await settled(page)
  const level = await lit(page, LEVEL_LINE)
  check("the level line between blocks and the pinned space's look like the upright ones", [pin, level].every((one) => looks(one) === looks(block) && centred(one)), { pin, level, block })
  await context.close()
}

async function look(browser: Browser, width: number, scale: number) {
  const name = `${width}px at ${scale}x`
  const context = await browser.newContext({ viewport: { width, height: 800 }, deviceScaleFactor: scale })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  await page.goto(`${site.origin}/demo.html?bots&archive`)
  await row(page, SESSION).click()
  await page.locator("[data-blocks='1']").waitFor()
  await reach(page, `${name}, one block`, 8)
  await page.evaluate(
    ([taskId, url]) =>
      (Reflect.get(window, "__roveDemo") as { push(event: string, data: unknown): void }).push("panel", {
        taskId,
        view: "browser",
        url,
        at: Date.now(),
      }),
    [SESSION, `${site.origin}/gallery.html`] as const,
  )
  await page.locator("[data-blocks='2']").waitFor()
  await reach(page, `${name}, a page beside the session`, 8)

  await arrived(page)
  const seam = await between(page)
  check(`${name}: the grip between two blocks covers the gap and both borders, not the left block's scrollbar`, !!seam?.left && !seam.bar && seam.right, seam)
  if (seam) {
    await page.mouse.move(seam.x, seam.y)
    await page.mouse.down()
    await page.mouse.move(seam.x - 40, seam.y, { steps: 4 })
    await page.waitForFunction((was) => (document.querySelector("[data-blocks]")?.className.includes("is-busy") ?? false) && was > 0, seam.width)
    await page.keyboard.press("Escape")
    await page.mouse.up()
    await settled(page)
    const back = await between(page)
    check(`${name}: Escape puts a dragged divider back`, back?.width === seam.width, { was: seam.width, now: back?.width })
  }

  const rail = await lit(page, RAIL_LINE)
  const block = await lit(page, BLOCK_LINE)
  check(`${name}: the sidebar's line and the one between blocks look the same under the pointer, held and focused`, looks(rail) === looks(block), { rail, block })
  check(`${name}: and lie in the middle of their gaps, as long as each other`, centred(rail) && centred(block) && rail.hover?.before === block.hover?.before && [rail.hover, rail.held, rail.focus].every((one) => JSON.stringify(one?.ends) === JSON.stringify(block.hover?.ends)), { rail, block })

  const start = await settled(page)
  check(`${name}: a slow drag from the edge of the block beside it resizes the sidebar`, (await drag(page, start + 8, 400, 60, 15)) === start + 60, await railWidth(page))
  check(`${name}: and so does one quick jump back`, (await drag(page, start + 68, 400, -60, 1)) === start, await railWidth(page))
  check(`${name}: a drag that ends over the page beside the session is not lost`, (await drag(page, start + 4, 400, width - start - 60, 2)) > start, await railWidth(page))
  await drag(page, (await railWidth(page)) + 4, 400, start - (await railWidth(page)), 3)

  const line = () =>
    page.evaluate(() => {
      const grip = [...document.querySelectorAll("[data-grip]")].find((one) => !one.closest("[data-blocks]"))
      return grip ? Number(getComputedStyle(grip, "::after").opacity) : -1
    })
  await page.mouse.move(600, 300)
  await page.waitForTimeout(300)
  const rest = await line()
  await page.mouse.move(start + 6, 300)
  await page.waitForTimeout(200)
  check(`${name}: the line shows as soon as the pointer is on it, and not before`, rest === 0 && (await line()) === 1, { rest, over: await line() })

  await page.mouse.click(start + 6, 400)
  await page.locator(".app.is-rail-folded").waitFor()
  await page.waitForTimeout(500)
  const strip = await page.evaluate(() => [100, 400, 700].every((y) => [0, 4, 9].every((x) => document.elementFromPoint(x, y)?.matches("[title]"))))
  check(`${name}: a press folds the sidebar and leaves a strip at the window's edge`, strip)
  await page.mouse.move(4, 400)
  await page.locator(".app.is-rail-peek").waitFor()
  await page.mouse.move(700, 400)
  await page.locator(".app.is-rail-peek").waitFor({ state: "detached" })
  await page.mouse.click(3, 400)
  await page.locator(".app.is-rail-folded").waitFor({ state: "detached" })

  await row(page, "B-ALFRED").click()
  await page.locator("[data-blocks='1']").waitFor()
  await reach(page, `${name}, a bot's chat`, 8)
  await page.getByRole("button", { name: "Launch archive" }).first().click()
  await page.locator("main > [data-group-chat]").waitFor()
  await reach(page, `${name}, a group chat`, 8)
  const group = await lit(page, RAIL_LINE)
  check(`${name}, a group chat: the sidebar's line is the same one`, looks(group) === looks(block) && centred(group) && JSON.stringify(group.hover?.ends) === JSON.stringify(rail.hover?.ends), group)
  await page.getByRole("button", { name: "Kanban", exact: true }).first().click()
  await page.locator("main > .page").first().waitFor()
  await reach(page, `${name}, a full page`, 0)
  const whole = await lit(page, RAIL_LINE)
  check(`${name}, a full page: the line lies on the border and looks the same`, looks(whole) === looks(block) && whole.hover?.ends[0] === 0, whole)
  await context.close()
}

const classic = engine === chromium
const browser = await engine.launch(
  classic ? { args: ["--disable-features=OverlayScrollbar"], ignoreDefaultArgs: ["--hide-scrollbars"] } : {},
)
try {
  await family(browser)
  await look(browser, 1100, 1)
  await look(browser, 1440, 1.25)
  await look(browser, 1920, 1.5)
} catch (err) {
  failures.push(whereStopped(err))
} finally {
  await browser.close()
  site.close()
}
if (failures.length > 0) {
  console.error(`${failures.length} failed:\n${failures.map((f) => `  ${f}`).join("\n")}`)
  process.exit(1)
}
console.log("grips: all steps passed")
