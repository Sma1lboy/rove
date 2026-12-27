import type { Browser, Page } from "@playwright/test"
import { PHONE, type Target, WIDE, holds, openEditor, openSession, until, utf8 } from "./edge-page.ts"
import type { Scene } from "./edges.ts"

const DRAWN_LATE_MS = 2000
const PANELS = /\/assets\/lazy-panels-[\w-]+\.js/
const more = (page: Page) => page.locator("[data-nav='browser-menu']").filter({ visible: true }).first()
const dots = (page: Page) => more(page).locator("i").first()
const closeItem = (page: Page) => page.getByRole("menuitem", { name: /^Close/ }).first()

export async function hold(page: Page, code = PANELS) {
  let letGo = () => {}
  const released = new Promise<void>((done) => {
    letGo = done
  })
  await page.route(code, async (route) => {
    await released
    await route.continue().catch(() => {})
  })
  return () => letGo()
}

async function onPhone(page: Page, at: Target, file: string): Promise<void> {
  page.setDefaultTimeout(15_000)
  await page.addInitScript(
    ([task, file]) => {
      if (window !== window.top || localStorage.getItem("rove.web.panels")) return
      const column = { kind: "browser", tabs: [{ id: "t1", urls: [`file:${file}`], at: 0 }], active: "t1", recent: ["t1"], next: 2 }
      localStorage.setItem("rove.web.panels", JSON.stringify({ [task as string]: { columns: [column], weights: {} } }))
      localStorage.setItem("rove.web.panelOpen", "1")
      localStorage.setItem("rove.web.phoneView", JSON.stringify({ [`${task}::tab-1`]: "browser" }))
    },
    [at.task, file],
  )
  await page.goto(at.url)
  await toFile(page, at)
}

async function toFile(page: Page, at: Target): Promise<void> {
  await openSession(page, at.task, more(page))
  await more(page).waitFor()
}

async function uncoloured(browser: Browser, at: Target, file: (name: string, text: string) => Promise<string>, name: string) {
  await file(name, Array.from({ length: 40 }, (_, i) => `export const value${i + 1} = ${i + 1}`).join("\n"))
  const page = await (await browser.newContext(WIDE)).newPage()
  page.setDefaultTimeout(15_000)
  const release = await hold(page, /\/assets\/diff-syntax-prism-[\w-]+\.js/)
  await page.addInitScript(
    ([task, column]) => {
      if (window !== window.top) return
      localStorage.setItem("rove.web.panels", JSON.stringify({ [task as string]: { columns: [JSON.parse(column as string)], weights: {} } }))
      localStorage.setItem("rove.web.panelOpen", "1")
    },
    [at.task, JSON.stringify({ kind: "browser", tabs: [{ id: "t1", urls: [`file:${name}`], at: 0 }], active: "t1", recent: ["t1"], next: 2 })],
  )
  await page.goto(at.url)
  const view = page.locator("section[data-kind='browser']").filter({ visible: true })
  const line = (n: number) => view.locator(`[data-row="${n - 1}"]`)
  await openSession(page, at.task, line(3))
  await page.locator("[data-quote-selection]").waitFor({ state: "attached" })
  const [from, to] = [await line(3).boundingBox(), await line(5).boundingBox()]
  if (!from || !to) throw new Error("the lines are not drawn")
  return {
    page,
    release,
    coloured: () => line(3).evaluate((el) => new Set([...el.querySelectorAll("*")].map((one) => getComputedStyle(one).color)).size),
    words: () => line(3).locator("[data-lines]").innerHTML(),
    selected: () => page.evaluate(() => String(getSelection())),
    async press() {
      await page.mouse.move(from.x + 90, from.y + from.height / 2)
      await page.mouse.down()
    },
    drag: () => page.mouse.move(to.x + 200, to.y + to.height / 2, { steps: 8 }),
  }
}

export const LATE: readonly Scene[] = [
  ["late code: More on a phone before its code is in", async ({ browser, at, check }, file) => {
    await file("late-more.txt", "one")
    const page = await (await browser.newContext(PHONE)).newPage()
    const release = await hold(page)
    await onPhone(page, at, "late-more.txt")
    await more(page).click()
    check("More shows it is loading when its code is not in yet", await until(() => dots(page).isVisible(), 2_000))
    check("and no menu is open until then", (await closeItem(page).count()) === 0)
    release()
    check("the menu opens by itself once the code is in", await until(() => closeItem(page).isVisible()))
    check("and the button is itself again", (await dots(page).count()) === 0)
    await page.keyboard.press("Escape")
    await until(async () => !(await closeItem(page).isVisible()))
    const asked: string[] = []
    page.on("request", (req) => PANELS.test(req.url()) && asked.push(req.url()))
    await more(page).click()
    check("after that it opens at once", await until(() => closeItem(page).isVisible(), 1_000))
    check("and asks for no more code", asked.length === 0, asked)
  }],
  ["late code: More, then back to the list", async ({ browser, at, check }, file) => {
    await file("late-back.txt", "one")
    const page = await (await browser.newContext(PHONE)).newPage()
    const release = await hold(page)
    await onPhone(page, at, "late-back.txt")
    await more(page).click()
    await until(() => dots(page).isVisible(), 2_000)
    await page.locator("[data-nav='back']").filter({ visible: true }).first().click()
    const loaded = page.waitForResponse((res) => PANELS.test(res.url()))
    release()
    await loaded
    check("a menu asked for before going back does not open over the list", !(await until(() => closeItem(page).isVisible(), 2_000)))
  }],
  ["late code: More when its code fails once", async ({ browser, at, check }, file) => {
    await file("late-once.txt", "one")
    const page = await (await browser.newContext(PHONE)).newPage()
    let failed = 0
    await page.route(PANELS, (route) => (failed++ === 0 ? route.fulfill({ status: 404, body: "" }) : route.continue()))
    await onPhone(page, at, "late-once.txt").catch(() => {})
    await until(() => failed > 1, 20_000)
    await toFile(page, at)
    await more(page).click()
    check("the page reloads itself when a file of an older build is gone, and More works", await until(() => closeItem(page).isVisible()), failed)
  }],
  ["late code: More when its code keeps failing", async ({ browser, at, check }, file) => {
    await file("late-never.txt", "one")
    const page = await (await browser.newContext(PHONE)).newPage()
    let gone = true
    await page.route(PANELS, (route) => (gone ? route.abort() : route.continue()))
    await onPhone(page, at, "late-never.txt").catch(() => {})
    const row = page.locator(`[data-row='${at.task}']`).filter({ visible: true }).first()
    const again = page.getByRole("button", { name: "Reload", exact: true }).filter({ visible: true }).first()
    check("code that keeps failing says so and offers a reload", await until(async () => {
      if (await row.isVisible()) await row.click({ timeout: 1_000 }).catch(() => {})
      return again.isVisible()
    }, 25_000), (await page.locator("body").innerText()).slice(0, 200))
    gone = false
    await again.click()
    await toFile(page, at)
    await more(page).click()
    check("and More works after it", await until(() => closeItem(page).isVisible()))
  }],
  ["late code: the page opens after a reload when its first code failed", async ({ browser, at, check }) => {
    const page = await (await browser.newContext(PHONE)).newPage()
    page.setDefaultTimeout(15_000)
    let gone = true
    const failed: string[] = []
    await page.route(/\/assets\/shared-[\w-]+\.js/, (route) => {
      if (!gone) return route.continue()
      failed.push(route.request().url())
      return route.abort()
    })
    await page.goto(at.url)
    await until(() => failed.length > 0)
    const row = page.locator(`[data-row='${at.task}']`).filter({ visible: true }).first()
    check("the page cannot open without its first code", failed.length > 0 && !(await row.isVisible()), failed)
    gone = false
    await page.reload()
    check("and opens after a reload once the code is back", await until(() => row.isVisible()), (await page.locator("body").innerText()).slice(0, 200))
  }],
  ["late code: colours that arrive while lines are being selected", async ({ browser, at, check }, file) => {
    const { page, release, coloured, press, drag, selected } = await uncoloured(browser, at, file, "late-colour.ts")
    const plain = await coloured()
    await press()
    await drag()
    const was = await selected()
    release()
    await page.waitForTimeout(1_000)
    await page.mouse.up()
    check("the colours come once the mouse is let go", await until(async () => (await coloured()) > plain), { plain, now: await coloured() })
    await page.waitForTimeout(300)
    check("and the same text is still selected", was.includes("value5") && (await selected()) === was, { was, now: await selected() })
  }],
  ["late code: the mouse goes down just before the colours are drawn", async ({ browser, at, check }, file) => {
    const { page, release, coloured, words, press, drag, selected } = await uncoloured(browser, at, file, "late-press.ts")
    const plain = await coloured()
    await page.evaluate((ms) => {
      const post = MessagePort.prototype.postMessage
      MessagePort.prototype.postMessage = function (this: MessagePort, ...args: unknown[]) {
        setTimeout(() => Reflect.apply(post, this, args), ms)
      }
    }, DRAWN_LATE_MS)
    release()
    await page.waitForTimeout(DRAWN_LATE_MS / 2)
    await press()
    const was = await words()
    await page.waitForTimeout(DRAWN_LATE_MS)
    check("a line under a pressed mouse keeps its text in place", (await words()) === was, { was, now: await words() })
    await drag()
    await page.mouse.up()
    const picked = await selected()
    check("and the drag selects", picked.includes("value5"), picked)
    check("the colours come once the mouse is let go", await until(async () => (await coloured()) > plain), { plain, now: await coloured() })
    await page.waitForTimeout(300)
    check("and the same text is still selected, to be quoted", (await selected()) === picked && (await page.locator("[data-quote-selection][data-open='true']").isVisible()), await selected())
  }],
  ["late code: unsaved text and a second reload before the editor is in", async ({ browser, at, check }, file) => {
    const path = await file("late-text.txt", "one")
    const { page, type, cut, shows, reload } = await openEditor(await browser.newContext(WIDE), at, path)
    await cut(true)
    await type(" two")
    const release = await hold(page)
    await page.reload()
    await page.waitForTimeout(1_500)
    check("the editor is not in before the second reload", (await page.locator("[data-text-editor]").count()) === 0)
    await cut(false)
    release()
    await reload()
    check("unsaved text is there after a reload that never got the editor", await shows("one two"))
    check("and it is saved", await holds(path, "one two"), await utf8(path))
  }],
]
