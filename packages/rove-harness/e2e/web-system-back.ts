import { execFileSync } from "node:child_process"
import { readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { Browser, BrowserContext, Page } from "@playwright/test"
import { ENGINE, button, conflict, field, hand, has, long, panel, shown, words } from "./cross/page.ts"
import { PHONE, type Step, WIDE, WRITER, address, check, home, pick, shoot, until, visit, walk } from "./docs/stand.ts"
import { skip } from "./steps.ts"
import { worktree } from "./tour/seed.ts"

const say = (what: string, ok: boolean, detail: unknown = "") => check(`${ENGINE}: ${what}`, ok, detail)
const { menu, mode, quick, typeEnd } = hand(true)
const MINE = "MINE not saved"
let work = ""
const put = (name: string, text: string) => writeFile(join(work, name), text)

const inRove = (page: Page) => page.url().startsWith(new URL(address()).origin) && !page.url().includes("build.json")
const sheet = (page: Page) => page.locator("dialog[open]").filter({ visible: true })
const rows = (page: Page) => page.locator("[data-row]").filter({ visible: true })
const tab = (page: Page, id: string) => page.locator(`[data-phone-tabs] [data-tab="${id}"]`).filter({ visible: true })
const onList = async (page: Page) => (await tab(page, "sessions").and(page.locator('[aria-current="page"]')).count()) > 0 && (await rows(page).count()) > 3
const level = (page: Page) => page.evaluate(() => (history.state as { roveBack?: number } | null)?.roveBack ?? 0)
const rest = (page: Page) => page.waitForTimeout(500)
const back = async (page: Page, times = 1) => {
  await page.evaluate(async (n) => {
    const log: string[] = []
    const note = (what: string) => log.push(`${Math.round(performance.now())} ${what} at ${JSON.stringify(history.state)}`)
    Reflect.set(window, "__backs", log)
    addEventListener("popstate", () => note("popstate"))
    for (let i = 0; i < n; i++) {
      if (i > 0) await new Promise((done) => setTimeout(done, 100))
      note("back")
      history.back()
    }
  }, times).catch(() => {})
  await rest(page)
}
const backs = (page: Page) => page.evaluate(() => Reflect.get(window, "__backs") as string[]).catch(() => [])
const toList = async (page: Page) => {
  for (let i = 0; i < 4 && !(await onList(page)); i++) await back(page)
}
const place = async (page: Page) => ({
  rove: inRove(page),
  list: await onList(page).catch(() => false),
  sheets: await sheet(page).count(),
  files: await field(page).count(),
  file: await panel(page).count(),
})
const leaves = async (page: Page, from: string) => {
  await back(page)
  say(`${from}, Back leaves Rove`, await until(async () => !inRove(page), 3000), await place(page))
}
const staysOnList = async (page: Page, after: string) =>
  say(`${after}: on the session list, still in Rove`, await until(() => onList(page), 3000), await place(page))

async function openFile(page: Page, name: string): Promise<void> {
  await quick(page, name)
  await panel(page).getByText("v1 = 1").first().waitFor()
}

async function layers(context: BrowserContext, A: string): Promise<void> {
  await put("a.ts", long("alpha"))
  const page = await visit(context, A, true)
  const twin = await visit(context, A, true)
  await openFile(twin, "a.ts")
  await openFile(page, "a.ts")
  await mode(page, "Edit")
  await has(page, "v1 = 1")
  await typeEnd(page, `\n${MINE}`)
  await put("a.ts", `// agent\n${long("agent")}`)
  await until(async () => (await conflict(page).count()) === 1)
  await button(page, "More").tap()
  await sheet(page).first().waitFor()
  await rest(page)
  await back(page)
  say("Back closes the open menu first", (await until(async () => (await sheet(page).count()) === 0, 3000)) && (await panel(page).count()) === 1, await place(page))
  say("and leaves no hint over the page", (await page.getByRole("tooltip").filter({ visible: true }).count()) === 0)
  say("and the unsaved text is still there", await has(page, MINE), (await words(page)).slice(-40))
  await shoot(page, `${ENGINE}-390-back-menu`)
  for (let step = 1; step <= 4 && !(await onList(twin)); step++) {
    await twin.locator('[data-nav="back"]').filter({ visible: true }).last().click()
    await rest(twin)
    await back(page)
    const [is, should] = [await place(page), await place(twin)]
    say(`Back ${step} from a file goes where the page's own button goes`, JSON.stringify(is) === JSON.stringify(should), { is, should })
    await shoot(page, `${ENGINE}-390-back-${step}`)
  }
  await page.goForward()
  say("the browser's Forward opens the session again", await until(async () => !(await onList(page)), 3000), await place(page))
  await until(async () => (await level(page)) === 2, 5000)
  await back(page)
  await staysOnList(page, "Back after Forward")
  await pick(page, A, true)
  await rest(page)
  if (!(await panel(page).count())) await quick(page, "a.ts")
  if (!(await has(page, MINE, 3000))) await mode(page, "Edit")
  say("after all of it the unsaved text is there", await has(page, MINE), await shown(page))
  say("and the agent's file was not overwritten", (await readFile(join(work, "a.ts"), "utf8")).startsWith("// agent"))
  await toList(page)
  await leaves(page, "on the list")
}

const UNSENT = "typed and not sent"
const composer = (page: Page) => page.locator("form[data-composer] textarea").filter({ visible: true }).first()

async function keepsUnsent(page: Page, leave: () => Promise<void>, how: string): Promise<void> {
  const row = page.locator("[data-row]").filter({ hasText: WRITER, visible: true }).first()
  const holds = async () => {
    await until(async () => (await row.isVisible()) || (await composer(page).isVisible()))
    if (!(await composer(page).isVisible())) await row.click()
    return until(async () => (await composer(page).inputValue().catch(() => "")) === UNSENT, 5000)
  }
  await until(async () => (await row.isVisible()) || (await composer(page).isVisible()))
  if (!(await composer(page).isVisible())) await row.click()
  await composer(page).waitFor()
  await rest(page)
  await composer(page).click()
  await page.keyboard.type(UNSENT)
  await leave()
  say(`${how} right after typing in a session leave Rove`, await until(async () => !inRove(page), 3000), await place(page).catch(() => ""))
  await page.goForward().catch(() => {})
  await until(async () => inRove(page), 3000)
  say("Forward brings back the words not sent", await holds(), await place(page))
  const { origin, hash } = new URL(address())
  await page.goto(`${origin}/build.json`)
  await page.goto(`${origin}/${hash}`)
  say("and so does opening Rove again", await holds(), await place(page))
}

async function fast(context: BrowserContext, A: string): Promise<void> {
  const page = await visit(context, A, true)
  await back(page, 2)
  await staysOnList(page, "two quick Backs from Files")
  await pick(page, A, true)
  await rest(page)
  await page.evaluate(() => {
    addEventListener("popstate", () => history.back(), { once: true })
    history.back()
  })
  await rest(page)
  say(
    "two Backs before the first is settled go back twice and leave Rove from a session",
    await until(async () => !inRove(page), 3000),
    await place(page),
  )
  await page.goForward().catch(() => {})
  say("Forward comes back to Rove", await until(async () => inRove(page), 3000), await place(page))
  await tab(page, "new").tap()
  await page.locator("form textarea").waitFor()
  await page.locator("form textarea").fill("kept draft")
  await back(page, 2)
  say("Back twice from a new session leaves Rove", await until(async () => !inRove(page), 3000), { ...(await place(page)), backs: await backs(page) })
  await page.goForward().catch(() => {})
  await tab(page, "new").tap()
  say(
    "coming back keeps the new-session draft",
    await until(async () => (await page.locator("form textarea").inputValue().catch(() => "")) === "kept draft", 3000),
  )
  await tab(page, "sessions").tap()
  await rows(page).first().waitFor()
  await pick(page, A, true)
  await rest(page)
  await page.locator('[data-nav="view"]').filter({ visible: true }).first().click()
  await sheet(page).first().waitFor()
  await rest(page)
  await back(page, 2)
  say("two quick Backs with a sheet open: the sheet is closed, still in Rove", inRove(page) && (await sheet(page).count()) === 0, await place(page))
  await toList(page)
  await leaves(page, "after fast Backs")
  const typed = await visit(context, A, true)
  await toList(typed)
  await keepsUnsent(typed, () => back(typed, 2), "two quick Backs")
}

async function closing(context: BrowserContext, A: string): Promise<void> {
  const page = await visit(context, A, true)
  await until(async () => (await sheet(page).count()) === 0)
  if ((await field(page).count()) > 0) await back(page)
  const open = async () => {
    await page.locator('[data-nav="view"]').filter({ visible: true }).first().click()
    await sheet(page).first().waitFor()
    await rest(page)
  }
  const closeThenBack = (after: number) =>
    page.evaluate(async (after) => {
      const top = [...document.querySelectorAll<HTMLElement>("dialog[open]")].filter((d) => d.getClientRects().length > 0).at(-1)
      top?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, bubbles: true, cancelable: true }))
      await new Promise((resolve) => setTimeout(resolve, after))
      const touch = new Event("touchstart", { bubbles: true })
      Object.defineProperty(touch, "touches", { value: [{ clientX: 2 }] })
      Object.defineProperty(PopStateEvent.prototype, "hasUAVisualTransition", { configurable: true, get: () => true })
      document.body.dispatchEvent(touch)
      history.back()
    }, after)
  for (const after of [0, 30, 120]) {
    await open()
    await closeThenBack(after)
    await rest(page)
    const gone = (await page.locator("dialog[open]").count()) === 0
    say(`a swipe back ${after} ms after a sheet starts closing goes no further than the session`, inRove(page) && !(await onList(page)) && gone, { ...(await place(page)), gone })
    await rest(page)
  }
  await open()
  await page.evaluate(() => history.back())
  await rest(page)
  const frozen = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>("[style]")].filter((el) => el.style.animationName === "none" || el.style.transitionProperty === "none" || el.style.transition === "none").map((el) => el.className.slice(0, 60)))
  say("and system Back leaves no element with its motion switched off", frozen.length === 0, frozen)
  await toList(page)
  await leaves(page, "after those")
}

async function lateFrames(context: BrowserContext, A: string): Promise<void> {
  const page = await visit(context, A, true)
  await toList(page)
  await rest(page)
  const heldFrames = (act: "back" | "new", hold: number) =>
    page.evaluate(
      async ({ act, hold }) => {
        const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
        const frame = window.requestAnimationFrame
        const push = history.pushState
        const go = history.go
        const waiting: FrameRequestCallback[] = []
        const calls: string[] = []
        window.requestAnimationFrame = (run) => waiting.push(run)
        history.pushState = (...args) => (calls.push("push"), push.apply(history, args))
        history.go = (by) => (calls.push("go"), go.call(history, by))
        const nudge = document.createElement("i")
        nudge.dataset.nav = "none"
        document.body.append(nudge)
        nudge.dataset.nav = "still none"
        if (act === "back") {
          await wait(0)
          history.back()
        } else document.querySelector<HTMLElement>('[data-phone-tabs] [data-tab="new"]')?.click()
        await wait(hold)
        const held = [...calls]
        window.requestAnimationFrame = frame
        for (const run of waiting) frame(run)
        await wait(700)
        nudge.remove()
        history.pushState = push
        history.go = go
        return { held, after: calls, level: (history.state as { roveBack?: number }).roveBack }
      },
      { act, hold },
    )
  const opened = await heldFrames("new", 900)
  say("a page slow to open keeps the one history entry made for it", opened.after.join() === "push" && opened.level === 1, opened)
  await page.locator("form textarea").waitFor()
  await rest(page)
  const closed = await heldFrames("back", 300)
  say("Back adds no history when a check was due before the next frame, and ends on the list", closed.after.length === 0 && closed.level === 0 && (await onList(page)), closed)
  await leaves(page, "after a slow Back")
}

async function lateOwn(context: BrowserContext, A: string): Promise<void> {
  for (const ms of [1500, 2600]) {
    const page = await visit(context, A, true)
    await toList(page)
    await rest(page)
    await pick(page, A, true)
    await page.waitForTimeout(800)
    await page.evaluate((ms) => {
      const go = history.go
      history.go = (by) => {
        history.go = go
        setTimeout(() => {
          Reflect.set(window, "__arrived", true)
          go.call(history, by)
        }, ms)
      }
    }, ms)
    await page.locator('[data-nav="back"]').filter({ visible: true }).last().click()
    await until(() => onList(page))
    await pick(page, A, true)
    const menu = ms > 2000
    if (menu) {
      await page.waitForTimeout(1200)
      await page.locator('[data-nav="view"]').filter({ visible: true }).first().click()
      await sheet(page).first().waitFor()
    }
    await page.waitForFunction(() => Reflect.get(window, "__arrived"))
    await rest(page)
    say(`Rove's own step back, ${ms} ms late, closes nothing`, !(await onList(page)) && (await sheet(page).count()) === (menu ? 1 : 0), await place(page))
    await back(page)
    if (menu) say("and a press of Back right after closes the menu only", (await sheet(page).count()) === 0 && !(await onList(page)), await place(page))
    else await staysOnList(page, "and a press of Back right after")
    await page.close()
  }
}

async function reload(context: BrowserContext, A: string): Promise<void> {
  const page = await visit(context, A, true)
  await page.reload()
  await page.locator('[data-nav="back"]').filter({ visible: true }).first().waitFor()
  await rest(page)
  say("a reload stays in the session", inRove(page) && !(await onList(page)), await place(page))
  await toList(page)
  await staysOnList(page, "Back from a session after a reload")
  await page.reload()
  await rows(page).first().waitFor()
  await rest(page)
  await staysOnList(page, "a reload on the list")
  await leaves(page, "reloaded on the list")
  const inbox = await visit(context, A, true)
  await toList(inbox)
  await tab(inbox, "inbox").click()
  await rest(inbox)
  await inbox.reload()
  await tab(inbox, "inbox").waitFor()
  await rest(inbox)
  await back(inbox)
  await staysOnList(inbox, "Back from Inbox after a reload")
  await leaves(inbox, "then")
  const more = await visit(context, A, true)
  await toList(more)
  await tab(more, "more").click()
  await more.locator('[data-more-row="routines"]').click()
  await rest(more)
  await more.reload()
  await rows(more).first().waitFor()
  await rows(more).filter({ hasText: WRITER }).first().click()
  await rest(more)
  await back(more)
  await staysOnList(more, "Back from a session opened on the list after a reload")
}

async function link(context: BrowserContext, A: string): Promise<void> {
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  const { origin, hash } = new URL(address())
  await page.goto(`${origin}/build.json`)
  await page.goto(`${origin}/?task=${A}${hash}`)
  await page.locator('[data-nav="back"]').filter({ visible: true }).first().waitFor()
  await rest(page)
  say("no code or token in the address or the history entry", !/token|code=/.test(page.url() + (await page.evaluate(() => JSON.stringify(history.state)))))
  await back(page)
  await staysOnList(page, "Back from a session opened by a link")
  await leaves(page, "then")
}

async function anchors(context: BrowserContext, A: string): Promise<void> {
  await put("a.ts", long("alpha"))
  const page = await visit(context, A, true)
  await openFile(page, "a.ts")
  const { origin } = new URL(address())
  const go = async (hash: string) => {
    await page.goto(`${origin}/${hash}`)
    await rest(page)
  }
  await go("#first")
  await back(page)
  say("Back after one such address closes the file", inRove(page) && (await panel(page).count()) === 0, await place(page))
  await openFile(page, "a.ts")
  for (const [hash, what] of [["#one", "an address that differs only after the #"], ["#one", "the same address again"], ["#two", "another one"]] as const) {
    await go(hash)
    say(`${what} keeps the open file`, (await panel(page).count()) === 1 && !(await onList(page)), await place(page))
  }
  await back(page)
  say("Back then closes the file", inRove(page) && (await panel(page).count()) === 0, await place(page))
  await toList(page)
  await staysOnList(page, "Back after those addresses")
  await go("#three")
  await staysOnList(page, "such an address opened on the list")
  await pick(page, A, true)
  await rest(page)
  say("a session still opens from there", !(await onList(page)), await place(page))
  await toList(page)
  await leaves(page, "after all of them")
}

async function dialogs(context: BrowserContext, A: string): Promise<void> {
  const page = await visit(context, A, true)
  await page.getByRole("button", { name: "Fix login redirect loop" }).filter({ visible: true }).last().click()
  await page.getByText("More", { exact: true }).filter({ visible: true }).last().click()
  await page.getByText(/^Rename/).filter({ visible: true }).first().click()
  const input = page.locator("dialog[open] input").filter({ visible: true }).first()
  await input.fill("typed and not saved")
  await rest(page)
  await back(page)
  say("Back in a form with typed text asks first", inRove(page) && (await page.locator("dialog[open] input").first().inputValue()) === "typed and not saved", await place(page))
  await shoot(page, `${ENGINE}-390-back-form`)
  await back(page)
  say("and another Back does not drop the text", inRove(page) && (await page.locator("dialog[open] input").first().inputValue().catch(() => "")) === "typed and not saved", await place(page))
  const settings = await visit(context, A, true)
  const appearance = settings.locator('dialog [data-section="appearance"]').filter({ visible: true })
  await toList(settings)
  await tab(settings, "more").click()
  await settings.locator('[data-more-row="settings"]').click()
  await appearance.click()
  await rest(settings)
  const depth = async () => settings.locator("dialog[open]").filter({ visible: true }).count()
  await back(settings)
  say("Back in a settings page shows the settings list", (await depth()) === 1 && (await appearance.count()) > 0, await place(settings))
  await back(settings)
  say("Back again closes Settings", (await depth()) === 0 && inRove(settings), await place(settings))
  await back(settings)
  await staysOnList(settings, "Back from More")
  await leaves(settings, "then")
}

async function frames(context: BrowserContext, A: string): Promise<void> {
  const site = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("<h1>a page</h1>", { headers: { "content-type": "text/html" } }) })
  const page = await visit(context, A, true)
  await page.evaluate(async (origin) => {
    const frame = document.createElement("iframe")
    const load = (url: string) =>
      new Promise((done) => {
        frame.addEventListener("load", () => setTimeout(done, 200), { once: true })
        if (frame.isConnected) (frame.contentWindow as Window).location.href = url
        else {
          frame.src = url
          document.body.append(frame)
        }
      })
    frame.id = "side"
    await load(`${origin}?1`)
    await load(`${origin}?2`)
  }, site.url.href)
  await back(page)
  say("a page in the side panel that moved goes back first", inRove(page) && !(await onList(page)) && page.frames().some((frame) => frame.url().endsWith("/?1")), await place(page))
  await page.evaluate((origin) => {
    const frame = document.querySelector("#side") as HTMLIFrameElement
    return new Promise<void>((done) => {
      frame.addEventListener("load", () => { frame.remove(); done() }, { once: true })
      ;(frame.contentWindow as Window).location.href = `${origin}?3`
    })
  }, site.url.href)
  await toList(page)
  await staysOnList(page, "Back after that panel is closed")
  await leaves(page, "then")
  site.stop(true)
}

async function apps(context: BrowserContext, A: string): Promise<void> {
  await context.addInitScript(() => Object.assign(window, { webkit: { messageHandlers: { shell: { postMessage() {} } } } }))
  const page = await visit(context, A, true)
  await rest(page)
  say("inside the phone apps the page adds no history", (await page.evaluate(() => history.state)) === null, await page.evaluate(() => history.state))
}

async function swipes(context: BrowserContext, A: string): Promise<void> {
  if (ENGINE !== "chromium") return skip("swipes, Playwright has touch drags in Chromium only")
  const swipe = async (page: Page, from: number) => {
    const cdp = await context.newCDPSession(page)
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", ...xs: number[]) =>
      cdp.send("Input.dispatchTouchEvent", { type, touchPoints: xs.map((x) => ({ x, y: 300 })) })
    await touch("touchStart", from)
    for (let x = from + 15; x < 340; x += 15) await touch("touchMove", x)
    await touch("touchEnd")
    await rest(page)
  }
  const page = await visit(context, A, true)
  await back(page)
  say("Back from Files goes to the session", inRove(page) && !(await onList(page)) && (await field(page).count()) === 0, await place(page))
  await swipe(page, 4)
  say("the page leaves a swipe from the left edge to the browser", !(await onList(page)), await place(page))
  await page.locator('[data-nav="view"]').filter({ visible: true }).first().click()
  await sheet(page).or(page.getByRole("menu")).first().waitFor()
  await rest(page)
  await swipe(page, 100)
  say("a swipe beside an open menu does not move the page behind it", !(await onList(page)), await place(page))
  await back(page)
  say("Back then closes the menu", (await page.getByRole("menu").filter({ visible: true }).count()) === 0 && !(await onList(page)), await place(page))
  await swipe(page, 100)
  await staysOnList(page, "the page's own swipe")
  await leaves(page, "then")
  await context.addInitScript(() => Object.assign(window, { webkit: { messageHandlers: { shell: { postMessage() {} } } } }))
  const app = await visit(context, A, true)
  await app.locator('[data-nav="back"]').filter({ visible: true }).last().click()
  await rest(app)
  await swipe(app, 4)
  await staysOnList(app, "in the phone app, a swipe from the left edge")
}

async function widths(context: BrowserContext, A: string): Promise<void> {
  const page = await visit(context, A, true)
  await page.getByRole("button", { name: "Fix login redirect loop" }).filter({ visible: true }).last().click()
  await page.getByText("More", { exact: true }).filter({ visible: true }).last().click()
  await page.getByText(/^Rename/).filter({ visible: true }).first().click()
  await sheet(page).first().waitFor()
  await until(async () => (await page.locator("dialog[open]").count()) === 1)
  const resize = async (to: typeof PHONE) => {
    await page.setViewportSize(to.viewport as { width: number; height: number })
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  }
  const levels: string[] = []
  const lengths: number[] = []
  for (let i = 0; i < 6; i++) {
    await resize(PHONE)
    await until(async () => (await level(page)) === 3, 5000)
    const narrow = await level(page)
    await resize(WIDE)
    await until(async () => (await level(page)) === 0, 5000)
    levels.push(`${narrow} to ${await level(page)}`)
    lengths.push(await page.evaluate(() => history.length))
  }
  say("a window made wide with a dialog open drops all its Back entries, six times", levels.every((at) => at === "3 to 0"), levels)
  say("and they do not pile up", new Set(lengths.slice(1)).size === 1 && lengths[1] <= lengths[0], lengths)
  await resize(PHONE)
  await until(async () => (await level(page)) === 3, 5000)
  await page.setViewportSize(WIDE.viewport as { width: number; height: number })
  void page.goBack().catch(() => {})
  say("one Back pressed as the window becomes wide leaves Rove", await until(async () => !inRove(page), 5000), await place(page))
}

async function wide(context: BrowserContext, A: string): Promise<void> {
  const page = await visit(context, A)
  await rest(page)
  say("a wide window adds no history", (await page.evaluate(() => history.state)) === null)
  await shoot(page, `${ENGINE}-1440-back`)
}

async function places(context: BrowserContext, A: string): Promise<void> {
  const page = await visit(context, A)
  const key = (name: string) => page.getByRole("button", { name, exact: true }).filter({ visible: true }).first()
  const open = () => page.evaluate(() => (JSON.parse(localStorage.getItem("rove.web.selection") ?? "{}") as { taskId?: string }).taskId)
  await page.locator("[data-row]").filter({ hasText: WRITER, visible: true }).first().click()
  await until(async () => (await open()) !== A)
  const B = await open()
  await page.reload()
  await rows(page).first().waitFor()
  say("after a reload, Rove's own Back can still be pressed", await until(() => key("Back").isEnabled()))
  await key("Back").click()
  say("and opens the session seen before", await until(async () => (await open()) === A), { now: await open(), A, B })
  await key("Forward").click()
  say("and Forward returns", await until(async () => (await open()) === B), { now: await open(), A, B })
}

async function real(context: BrowserContext, A: string): Promise<void> {
  if (!process.env.ROVE_WALK_HEADED) return skip("real keys, they need ROVE_WALK_HEADED, X and xdotool")
  const read = async (page: Page, expression: string) => {
    const cdp = await page.context().newCDPSession(page)
    const { result } = await cdp.send("Runtime.evaluate", { expression, returnByValue: true })
    await cdp.detach()
    return result.value as unknown
  }
  const press = async (page: Page, ...keys: string[]) => {
    await read(page, "document.activeElement?.blur()")
    execFileSync("xdotool", ["key", "--delay", "0", ...keys])
    await Bun.sleep(700)
  }
  const list = (page: Page) => read(page, `[...document.querySelectorAll("[data-row]")].filter((row) => row.getClientRects().length).length > 3`)
  const { origin, hash } = new URL(address())
  const enter = async (within = context) => {
    const page = await within.newPage()
    await page.goto(`${origin}/build.json`)
    await page.goto(`${origin}/?task=${A}${hash}`)
    await page.bringToFront()
    await Bun.sleep(3000)
    return page
  }
  const cold = await enter()
  console.log(`note: untouched page, active=${await read(cold, "navigator.userActivation.hasBeenActive")}`)
  await press(cold, "alt+Left")
  console.log(`note: Back on a page never touched ${inRove(cold) ? "stays in" : "leaves"} Rove${inRove(cold) && (await list(cold)) ? ", on the list" : ""}`)
  await cold.close()
  const page = await enter()
  await page.mouse.click(260, 300)
  await press(page, "alt+Left", "alt+Left")
  say("two real Back presses at once go to the list and then leave Rove", !inRove(page))
  await page.close()
  const again = await enter()
  await again.mouse.click(260, 300)
  await press(again, "alt+Left")
  say("one real Back goes to the list", inRove(again) && (await list(again)) === true)
  await press(again, "alt+Right")
  say("a real Forward opens the session", (await list(again)) === false)
  await press(again, "alt+Left")
  say("a real Back returns to the list", inRove(again) && (await list(again)) === true)
  await press(again, "alt+Left")
  say("and the next one leaves", !inRove(again))
  await again.close()
  const touch = await (context.browser() as Browser).newContext({ viewport: null, hasTouch: true })
  const typed = await enter(touch)
  await press(typed, "alt+Left")
  await keepsUnsent(typed, () => press(typed, "alt+Left", "alt+Left"), "two real Back presses")
}

const steps: Step[] = [
  ["layers", PHONE, layers],
  ["fast", PHONE, fast],
  ["closing", PHONE, closing],
  ["late-frames", PHONE, lateFrames],
  ["late-own", PHONE, lateOwn],
  ["reload", PHONE, reload],
  ["link", PHONE, link],
  ["anchors", PHONE, anchors],
  ["dialogs", PHONE, dialogs],
  ["frames", PHONE, frames],
  ["apps", PHONE, apps],
  ["swipes", PHONE, swipes],
  ["widths", PHONE, widths],
  ["wide", WIDE, wide],
  ["places", WIDE, places],
  ["real", { viewport: null }, real],
]
await walk(steps, {
  prepare: async (_, A) => {
    work = await worktree(home, A)
  },
})
