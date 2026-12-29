import type { BrowserContext, Page } from "@playwright/test"
import { engine, touching } from "./browser.ts"
import { step } from "./steps.ts"
import { countRowDraws } from "./web-row-draws.ts"
import { openWebSite } from "./web-site.ts"

const SESSION = "T-WORK"
const OTHER = "T-IDLE"
const BOT = "B-ALFRED"
const WIDE = { width: 1600, height: 900 }

const site = await openWebSite(process.env.ROVE_BLOCKS_URL)
const failures: string[] = []
const check = (what: string, ok: boolean, detail: unknown = "") => {
  step()
  console.log(`${ok ? "✓" : "✗"} ${what}${ok ? "" : ` ${JSON.stringify(detail)}`}`)
  if (!ok) failures.push(what)
}
const same = (what: string, got: unknown, want: unknown) =>
  check(what, JSON.stringify(got) === JSON.stringify(want), { got, want })

const row = (page: Page, id: string) => page.locator(`[data-rail-body] [data-row='${id}']`)
const tab = (page: Page, kind: string) => page.locator(`[data-block-tab^='${kind}']`).first()
const blocks = (page: Page, n: number) => page.locator(`[data-blocks='${n}']`).waitFor()
const frame = (page: Page) =>
  page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null)))))
const rowDraws = (page: Page) => page.evaluate(() => (Reflect.get(window, "__rowDraws") as { rows: number }).rows)

const heads = (page: Page): Promise<string[][]> =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("[data-blocks] [data-block-head]")]
      .map((head) => ({ head, at: head.getBoundingClientRect() }))
      .sort((a, b) => a.at.left - b.at.left || a.at.top - b.at.top)
      .map(({ head }) =>
        [...head.querySelectorAll("[data-block-tab]")].map(
          (one) =>
            `${(one.getAttribute("data-block-tab") ?? "").split(":")[0]}${one.querySelector("[aria-selected='true']") ? "*" : ""}`,
        ),
      ),
  )
const focused = (page: Page): Promise<string> =>
  page.evaluate(() => document.querySelector("[data-block-focused]")?.getAttribute("data-kind") ?? "")
const mainWidth = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const all = [...document.querySelectorAll<HTMLElement>("[data-blocks] [data-block-head]")].map((head) =>
      head.getBoundingClientRect(),
    )
    return Math.round(all.sort((a, b) => a.left - b.left)[0]?.width ?? 0)
  })
const pushPage = (page: Page, url: string) =>
  page.evaluate(
    ([taskId, to]) =>
      (Reflect.get(window, "__roveDemo") as { push(event: string, data: unknown): void }).push("panel", {
        taskId,
        view: "browser",
        url: to,
        at: Date.now(),
      }),
    [SESSION, url] as const,
  )

async function middle(page: Page, sel: string): Promise<{ x: number; y: number; w: number; h: number }> {
  const box = await page.locator(sel).filter({ visible: true }).first().boundingBox()
  if (!box) throw new Error(`nothing at ${sel}`)
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, w: box.width, h: box.height }
}
async function lift(page: Page, sel: string): Promise<void> {
  const from = await middle(page, sel)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  for (let i = 1; i <= 6; i++) await page.mouse.move(from.x + i * 2, from.y + i)
}
const clicksLand = (): boolean => {
  const probe = document.body.appendChild(document.createElement("i"))
  let heard = false
  const hear = () => {
    heard = true
  }
  document.addEventListener("click", hear)
  probe.dispatchEvent(new MouseEvent("click", { bubbles: true }))
  document.removeEventListener("click", hear)
  probe.remove()
  return heard
}
async function drop(page: Page, x: number, y: number): Promise<void> {
  await page.mouse.move(x, y, { steps: 12 })
  await frame(page)
  await page.mouse.up()
  await frame(page)
  await page.waitForFunction(clicksLand)
}
async function pull(page: Page, dx: number): Promise<void> {
  const bar = await page.evaluate(() => {
    const upright = [...document.querySelectorAll<HTMLElement>("[data-block-divider]")]
      .map((one) => one.getBoundingClientRect())
      .find((at) => at.height > at.width)
    return upright ? { x: upright.left + upright.width / 2, y: upright.top + upright.height / 2 } : null
  })
  if (!bar) throw new Error("no divider between the left and right blocks")
  await page.mouse.move(bar.x, bar.y)
  await page.mouse.down()
  await page.mouse.move(bar.x + dx, bar.y, { steps: 15 })
  await page.mouse.up()
  await frame(page)
}
async function open(context: BrowserContext, width = WIDE.width): Promise<Page> {
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  await page.setViewportSize({ width, height: WIDE.height })
  await page.goto(`${site.origin}/demo.html?bots`)
  await row(page, SESSION).click()
  await page.locator("[data-blocks]").waitFor()
  return page
}

const browser = await engine.launch()
try {
  const context = await browser.newContext({ viewport: WIDE })
  await context.addInitScript(countRowDraws)
  const page = await open(context)
  await blocks(page, 1)
  const [alone = []] = await heads(page)
  check("a session opens as one block", alone.length > 0 && (await heads(page)).length === 1, await heads(page))
  const first = await focused(page)

  const launch = (on: Page, kind: string) => on.locator(`[data-block-launch='${kind}']`).first()
  const add = async (on: Page, nth: number, name: string) => {
    await on.locator("[data-block-add]").nth(nth).click()
    await on.getByRole("menuitem", { name, exact: true }).click()
  }
  await launch(page, "files").click()
  await blocks(page, 2)
  same("the Files icon beside the chat opens Files in a block of its own", await heads(page), [alone, ["files*"]])
  same("and stays pressed while Files is in sight", await launch(page, "files").getAttribute("aria-pressed"), "true")
  await launch(page, "files").click()
  await blocks(page, 1)
  same("pressing it again closes Files", await heads(page), [alone])

  await pushPage(page, "https://example.com/")
  await blocks(page, 2)
  same("a page the agent opens gets its own block on the right", (await heads(page))[1], ["page*"])
  same("and the block the person was in keeps the keyboard", await focused(page), first)

  await launch(page, "files").click()
  await blocks(page, 3)
  same("Files opens between the chat and the page", (await heads(page)).slice(1), [["files*"], ["page*"]])
  await lift(page, "[data-block-tab^='files']")
  const beside = await middle(page, "[data-block-tab^='page:']")
  await drop(page, beside.x + beside.w / 4, beside.y)
  await blocks(page, 2)
  same("a tab dragged onto another block's tabs joins that block", (await heads(page))[1], ["page", "files*"])

  let drawn = await rowDraws(page)
  await tab(page, "page:").click()
  await frame(page)
  same("clicking a tab shows it", (await heads(page))[1], ["page*", "files"])
  same("and makes its block the focused one", await focused(page), "browser")
  await page.keyboard.press("Control+]")
  await frame(page)
  same("Ctrl+] steps through the tabs of the focused block", await heads(page), [alone, ["page", "files*"]])
  await page.keyboard.press("Control+[")
  await frame(page)
  same("Ctrl+[ steps back", await heads(page), [alone, ["page*", "files"]])
  check("switching tabs draws no row of the session list", (await rowDraws(page)) === drawn, (await rowDraws(page)) - drawn)

  await lift(page, "[data-block-tab^='files']")
  const lead = await middle(page, "[data-block-tab^='page:']")
  await drop(page, lead.x - lead.w / 4, lead.y)
  same("a tab dragged along its block's tabs lands where it is dropped", (await heads(page))[1], ["files*", "page"])

  await lift(page, "[data-block-tab^='page:']")
  const body = await middle(page, "[data-block-body][data-tp-region='panel']")
  await page.mouse.move(body.x, body.y + body.h / 2 - 30, { steps: 12 })
  await frame(page)
  check("a drag over a block's edge shows where the tab will go", (await page.locator("[data-block-drop]").count()) === 1)
  await page.mouse.up()
  await blocks(page, 3)
  same("a tab dropped on a block's lower edge splits it", await heads(page), [alone, ["files*"], ["page*"]])

  await page.evaluate(() => {
    const real = Storage.prototype.setItem
    const seen = { writes: 0, full: false }
    Reflect.set(window, "__layout", seen)
    Storage.prototype.setItem = function (key, value) {
      if (key !== "rove.web.blocks") return real.call(this, key, value)
      seen.writes++
      if (seen.full) throw new DOMException("full", "QuotaExceededError")
      real.call(this, key, value)
    }
  })
  const layout = (full?: boolean) =>
    page.evaluate((to) => {
      const seen = Reflect.get(window, "__layout") as { writes: number; full: boolean }
      if (to !== undefined) seen.full = to
      return seen.writes
    }, full)
  const before = await mainWidth(page)
  drawn = await rowDraws(page)
  await pull(page, -150)
  check("dragging a divider resizes the blocks beside it", Math.abs(before - (await mainWidth(page)) - 150) <= 2, {
    before,
    after: await mainWidth(page),
  })
  check("and draws no row of the session list", (await rowDraws(page)) === drawn, (await rowDraws(page)) - drawn)
  same("and saves the layout once, when the drag ends", await layout(), 1)
  await layout(true)
  await pull(page, 40)
  check(
    "with the browser's storage full the drag still moves the divider and ends",
    Math.abs(before - (await mainWidth(page)) - 110) <= 2 && (await page.locator(".app.is-dragging").count()) === 0,
    { before, after: await mainWidth(page) },
  )
  await layout(false)
  await pull(page, -40)
  const wide = await mainWidth(page)
  await page.locator("[data-block-divider='row']").first().focus()
  await page.keyboard.press("ArrowLeft")
  await frame(page)
  same("an arrow key on a divider moves it 16px", wide - (await mainWidth(page)), 16)

  const kept = { heads: await heads(page), width: await mainWidth(page) }
  await page.reload()
  await blocks(page, 3)
  same("a reload brings the blocks back", { heads: await heads(page), width: await mainWidth(page) }, kept)

  await row(page, OTHER).click()
  await page.locator("[data-blocks='1']").waitFor()
  await row(page, SESSION).click()
  await blocks(page, 3)
  same("and so does coming back from another session", await heads(page), kept.heads)

  const close = async (kind: string) => {
    await tab(page, kind).hover()
    await tab(page, kind).getByRole("button", { name: "Close", exact: true }).click()
  }
  await close("files")
  await blocks(page, 2)
  await close("page:")
  await blocks(page, 1)
  same("closing a block's last tab gives its room back", await heads(page), [alone])

  await pushPage(page, "https://example.com/again")
  await page.locator("[data-browser-unread]").waitFor()
  same("a page the person closed is not opened again by the agent", await heads(page), [alone])
  await launch(page, "browser").click()
  await blocks(page, 2)
  same("it opens again from the Browser icon, on the right", (await heads(page))[1], ["page*"])
  const mine = page.locator("[data-block-tab^='chat:'] ~ [data-block-tab^='page:']")
  await add(page, 0, "New web page")
  await mine.waitFor()
  same("+ opens a web page as a tab of the block it is in", (await heads(page)).map((one) => one.at(-1)), ["page*", "page*"])
  await mine.getByRole("button", { name: "Close", exact: true }).click()
  await mine.waitFor({ state: "detached" })
  same("and closing it shows the chat again", await heads(page), [alone, ["page*"]])
  await add(page, 1, "New web page")
  await page.locator("[data-block-tab^='page:'] ~ [data-block-tab^='page:']").waitFor()
  same("+ of another block opens the page in that block", (await heads(page))[1], ["page", "page*"])
  await page.locator("[data-block-tab^='page:'] ~ [data-block-tab^='page:']").click({ button: "right" })
  await page.getByRole("menuitem", { name: "Split right", exact: true }).click()
  await blocks(page, 3)
  same("Split right in a tab's menu moves it into a new block", (await heads(page)).slice(1), [["page*"], ["page*"]])
  await close("page:")
  await blocks(page, 2)

  await launch(page, "browser").click()
  await blocks(page, 1)
  same("the Browser icon, pressed while a page is in sight, puts the pages away", await heads(page), [alone])
  await launch(page, "browser").click()
  await blocks(page, 2)
  same("and the next press brings them back", (await heads(page))[1], ["page*"])

  await pull(page, -900)
  const shown = await page.locator("[data-block-launch]").count()
  await page.locator("[data-block-more]").first().click()
  const tucked = await page.getByRole("menuitem", { name: "Share session", exact: true }).count()
  await page.keyboard.press("Escape")
  check("icons that do not fit a narrow block move into its ⋯ menu", shown > 0 && shown < 5 && tucked === 1, { shown, tucked })

  await page.setViewportSize({ width: 760, height: WIDE.height })
  await page.locator("[data-blocks-folded]").waitFor()
  const folded = await heads(page)
  check("a narrow window shows one block with every tab", folded.length === 1 && (folded[0]?.length ?? 0) === alone.length + 1, folded)
  await page.locator("[data-block-tab^='page:']").first().click()
  await page.locator("section[data-kind='browser'] input").filter({ visible: true }).first().click()
  await page.waitForTimeout(250)
  const pressed = (await heads(page))[0] ?? []
  check("a press inside the one block keeps the tab that is looked at in front", pressed.at(-1) === "page*", pressed)
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press("Control+1")
  await page.waitForFunction(() => document.querySelector("[data-blocks] [data-block-tab] [aria-selected='true']")?.closest("[data-block-tab]") === document.querySelector("[data-blocks] [data-block-tab]"))
  check("and Ctrl+1 goes to the first tab that block shows", ((await heads(page))[0] ?? [])[0]?.endsWith("*") === true, await heads(page))
  await page.setViewportSize({ width: 520, height: WIDE.height })
  await page.locator("[data-blocks]").waitFor({ state: "detached" })
  check(
    "a phone-width window has no blocks and nothing wider than the screen",
    await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth),
  )
  await page.setViewportSize(WIDE)
  await blocks(page, 2)
  same("widening it again puts the blocks back", (await heads(page))[1], ["page*"])

  await row(page, BOT).click()
  await page.locator("[data-blocks='1']").waitFor()
  await page.locator("[data-block-add]").first().click()
  await tab(page, "page:").waitFor()
  same("a bot's + has one thing to open, so it opens it without a menu", {
    tabs: (await heads(page)).map((one) => one.at(-1)),
    menus: await page.getByRole("menu").count(),
  }, { tabs: ["page*"], menus: 0 })
  await context.close()

  const touch = await browser.newContext({ viewport: WIDE, hasTouch: true })
  const held = await open(touch)
  await pushPage(held, "https://example.com/")
  await blocks(held, 2)
  await held.locator("[data-block-add]").nth(1).click()
  await held.getByRole("menuitem", { name: "New web page", exact: true }).click()
  await held.locator("[data-block-tab^='page:'] ~ [data-block-tab^='page:']").waitFor()
  const finger = await touching(held)
  const from = await middle(held, "[data-block-tab^='page:'] ~ [data-block-tab^='page:']")
  const onto = await middle(held, "[data-block-body][data-tp-region='panel']")
  await finger("touchStart", from)
  await held.waitForTimeout(700)
  for (let i = 1; i <= 10; i++) {
    await finger("touchMove", { x: from.x + ((onto.x - from.x) * i) / 10, y: from.y + ((onto.y + onto.h / 2 - 30 - from.y) * i) / 10 })
    await frame(held)
  }
  await finger("touchEnd")
  await blocks(held, 3)
  same("on a touch screen a tab pressed and held drags the same way", (await heads(held)).slice(1), [["page*"], ["page*"]])
  await touch.close()

  const old = async (stored: Record<string, string>, count: number): Promise<string[][]> => {
    const carried = await browser.newContext({ viewport: WIDE })
    await carried.addInitScript((keys) => {
      if (window !== window.top || localStorage.getItem("rove.web.panels")) return
      for (const [key, value] of Object.entries(keys)) localStorage.setItem(key, value)
    }, stored)
    const from = await open(carried)
    await blocks(from, count)
    const seen = await heads(from)
    await carried.close()
    return seen
  }
  const panels = (columns: unknown[]) => JSON.stringify({ [SESSION]: { columns, weights: {} } })

  const desktop = await browser.newContext({ viewport: WIDE })
  await desktop.addInitScript((stored) => {
    if (window !== window.top) return
    if (!localStorage.getItem("rove.web.panels")) {
      localStorage.setItem("rove.web.panels", stored)
      localStorage.setItem("rove.web.panelOpen", "1")
    }
    const views: Record<string, unknown> = {}
    Reflect.set(window, "__views", views)
    const info = (panelKey: string, url: string) => ({ id: panelKey, panelKey, url, title: "page", owner: "human" })
    const own: Record<string, unknown> = {
      attach: async (o: { panelKey: string; url: string }) => info(o.panelKey, o.url),
      navigate: async (id: string, url: string) => info(id, url),
      setBounds: async (id: string, bounds: unknown) => void Object.assign(views, { [id]: bounds }),
      setVisible: async (id: string, on: boolean) => void (on || delete views[id]),
    }
    Reflect.set(window, "roveDesktop", {
      browser: new Proxy(own, {
        get: (at, key: string) => at[key] ?? (key.startsWith("on") ? () => () => {} : async () => null),
      }),
    })
  }, panels([{ kind: "browser", active: "t1", tabs: [{ id: "t1", urls: ["http://localhost:4999/"], at: 0 }] }]))
  const native = await open(desktop)
  await blocks(native, 2)
  const placed = async (): Promise<{ ok: boolean; detail: unknown }> => {
    await native.waitForTimeout(400)
    const views = await native.evaluate(() => Reflect.get(window, "__views") as Record<string, { x: number; width: number }>)
    const at = await native.locator("section[data-kind='browser']").filter({ visible: true }).first().boundingBox()
    const view = views[`${SESSION}:t1`]
    const ok =
      Object.keys(views).length === 1 && !!view && !!at && Math.abs(view.x - at.x) <= 12 && Math.abs(view.width - at.width) <= 12
    return { ok, detail: { views, at } }
  }
  let seen = await placed()
  check("in Rove Desktop the native page sits in its block, alone", seen.ok, seen.detail)
  await pull(native, -100)
  seen = await placed()
  check("and follows its block when a divider moves", seen.ok, seen.detail)
  await launch(native, "files").click()
  await tab(native, "files").waitFor()
  await lift(native, "[data-block-tab^='files']")
  await native.waitForTimeout(400)
  same("a native page gets out of the way while a tab is dragged", await native.evaluate(() => Object.keys(Reflect.get(window, "__views"))), [])
  const over = await middle(native, "[data-block-tab^='page:']")
  await drop(native, over.x + over.w / 4, over.y)
  await native.locator("[data-block-tab^='page:'] ~ [data-block-tab^='files']").waitFor()
  await native.waitForTimeout(400)
  same("a native page behind another tab is hidden", await native.evaluate(() => Object.keys(Reflect.get(window, "__views"))), [])
  await tab(native, "page:").click()
  seen = await placed()
  check("and comes back with its tab", seen.ok, seen.detail)
  await row(native, OTHER).click()
  await native.locator("[data-blocks='1']").waitFor()
  await native.waitForTimeout(400)
  same("leaving the session hides its native page", await native.evaluate(() => Object.keys(Reflect.get(window, "__views"))), [])
  await desktop.close()
  const columns = await old(
    { "rove.web.panels": panels([{ kind: "quota" }, { kind: "files" }]), "rove.web.panelOpen": "1" },
    3,
  )
  same("the columns of the old side panel become blocks in the same order", columns.slice(1), [["quota*"], ["files*"]])
  const side = await old(
    { "rove.web.panels": panels([{ kind: "chat" }]), "rove.web.panelOpen": "1", "rove.web.chatSidebar": "1" },
    2,
  )
  const pagesBehind = [1, 2, 3].map((n) => ({ id: `t${n}`, urls: [`http://localhost:499${n}/`], at: 0 }))
  const collapsed = await browser.newContext({ viewport: WIDE })
  await collapsed.addInitScript((stored) => {
    if (window !== window.top || localStorage.getItem("rove.web.panels")) return
    localStorage.setItem("rove.web.panels", stored)
    localStorage.setItem("rove.web.panelOpen", "0")
  }, panels([{ kind: "files" }, { kind: "browser", active: "t2", next: 4, tabs: pagesBehind }]))
  const closed = await open(collapsed)
  await blocks(closed, 1)
  await closed.reload()
  await blocks(closed, 1)
  same("a side panel that was collapsed opens no block and loads none of its pages", {
    heads: (await heads(closed)).length,
    pages: await closed.locator("[data-block-body^='page:']").count(),
  }, { heads: 1, pages: 0 })
  await launch(closed, "browser").click()
  await blocks(closed, 2)
  same("the Browser icon brings its pages back with the same one in front", (await heads(closed))[1], ["page", "page*", "page"])
  await collapsed.close()
  same("and a chat that was kept in the side panel stays on the right, beside its terminal", side, [["term*"], ["chat*"]])
} catch (err) {
  failures.push(err instanceof Error ? (err.message.split("\n")[0] ?? "") : String(err))
} finally {
  await browser.close()
  site.close()
}
if (failures.length > 0) {
  console.error(`${failures.length} failed:\n${failures.map((f) => `  ${f}`).join("\n")}`)
  process.exit(1)
}
console.log("blocks: all steps passed")
