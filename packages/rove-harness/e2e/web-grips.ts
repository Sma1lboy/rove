import { type Browser, type Page, chromium } from "@playwright/test"
import { engine, whereStopped } from "./browser.ts"
import { step } from "./steps.ts"
import { openWebSite } from "./web-site.ts"

const SESSION = "T-WORK"
const site = await openWebSite(process.env.ROVE_GRIPS_URL)
const failures: string[] = []
const check = (what: string, ok: boolean, detail: unknown = "") => {
  step()
  console.log(`${ok ? "✓" : "✗"} ${what}${ok ? "" : ` ${JSON.stringify(detail).slice(0, 400)}`}`)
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

async function drag(page: Page, fromX: number, y: number, by: number, steps: number) {
  await page.mouse.move(fromX, y)
  await page.mouse.down()
  await page.mouse.move(fromX + by, y, { steps })
  await page.mouse.up()
  return settled(page)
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
  await page.getByRole("button", { name: "Kanban", exact: true }).first().click()
  await page.locator("main > .page").first().waitFor()
  await reach(page, `${name}, a full page`, 0)
  await context.close()
}

const classic = engine === chromium
const browser = await engine.launch(
  classic ? { args: ["--disable-features=OverlayScrollbar"], ignoreDefaultArgs: ["--hide-scrollbars"] } : {},
)
try {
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
