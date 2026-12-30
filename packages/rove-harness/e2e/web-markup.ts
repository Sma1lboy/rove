import { mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type Browser, type Frame, type Page, chromium, webkit } from "@playwright/test"
import { PREFIX, claim, release, sweepStale } from "./away/cleanup.ts"
import { browserColumn, hopFrom } from "./browser-place/site.ts"
import { lesson, lessonAt } from "./markup/lesson.ts"
import { drawnCapture, marksIn } from "./markup/picture.ts"
import { button, openShadows, tools } from "./markup/tools.ts"
import { matching, step } from "./steps.ts"
import { type Home, api, seedHome, stopHome } from "./tour/seed.ts"
import { type Bridge, startBridge, stopBridge } from "./tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const SHOTS = process.env.ROVE_MARKUP_SHOTS
const kind = process.env.ROVE_WALK_BROWSER === "webkit" ? webkit : chromium
const failures: string[] = []
const check = (what: string, ok: boolean, detail: unknown = "") => {
  step()
  const more = typeof detail === "string" ? detail : JSON.stringify(detail)
  console.log(`${ok ? "✓" : "✗"} ${what}${more ? `: ${more}` : ""}`)
  if (!ok) failures.push(what)
}

const root = await mkdtemp(join(tmpdir(), PREFIX))
await sweepStale(tmpdir(), console.log)
claim(root)
let home: Home | null = null
let bridge: Bridge | null = null
let browser: Browser | null = null
const late = setTimeout(() => {
  console.error("the markup walk took over four minutes")
  void browser?.close()
}, 240_000)
let hop: ReturnType<typeof hopFrom> | null = null

async function visit(url: string, task: string, path: string, phone: boolean) {
  const context = await (browser as Browser).newContext({
    ...(phone
      ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
      : { viewport: { width: 1600, height: 900 } }),
    ...(SHOTS && !phone ? { recordVideo: { dir: join(SHOTS, "video"), size: { width: 1600, height: 900 } } } : {}),
  })
  await context.addInitScript(openShadows)
  await context.addInitScript(
    ([id, column, port]) => {
      if (window !== window.top || localStorage.getItem("rove.web.panels")) return
      localStorage.setItem("rove.web.panels", JSON.stringify({ [id as string]: { columns: [column], weights: {} } }))
      localStorage.setItem("rove.web.panelOpen", "1")
      localStorage.setItem("rove.web.panelWidth", "860")
      localStorage.setItem("rove.web.phoneView", JSON.stringify({ [`${id}::tab-1`]: "browser" }))
      localStorage.setItem("rove.proxyPorts.v1", JSON.stringify({ default: [port] }))
    },
    [task, browserColumn(lessonAt(path)), lesson.port] as const,
  )
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  if (!process.env.ROVE_MARKUP_REAL_CAPTURE) await drawnCapture(page)
  await page.goto(url)
  await page.locator(`[data-row='${task}']`).filter({ visible: true }).first().click()
  const at = page.locator("section[data-kind='browser'] iframe").filter({ visible: true }).first()
  if (phone && !(await at.waitFor({ timeout: 4000 }).then(() => true, () => false))) {
    await page.locator('[data-nav="view"]').filter({ visible: true }).first().click()
    await page.locator("dialog[open]").getByText("Browser", { exact: true }).click()
  }
  await at.waitFor()
  const frame = async (): Promise<Frame> => {
    const found = await (await at.elementHandle())?.contentFrame()
    if (!found) throw new Error("the page has no frame")
    return found
  }
  return { page, bar: page, at, frame, box: async () => (await at.boundingBox())! }
}

type Seat = Awaited<ReturnType<typeof visit>>
const sent = async () => {
  const dir = join((home as Home).home, ".rove", "attachments")
  const names = (await readdir(dir).catch(() => [] as string[])).filter((name) => name.endsWith(".png"))
  return new Map(names.map((name) => [name, join(dir, name)]))
}

async function shot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return
  await mkdir(SHOTS, { recursive: true })
  await page.screenshot({ path: join(SHOTS, `${kind.name()}-${name}.png`) })
}

async function send(seat: Seat): Promise<Buffer[]> {
  const before = await sent()
  await button(seat.page, "Add to chat").click()
  await button(seat.page, "Add to chat").waitFor({ state: "hidden" })
  for (let i = 0; i < 400 && (await seat.page.locator('button[aria-label="Mark up this page"][aria-pressed="true"]').count()) > 0; i++) await seat.page.waitForTimeout(100)
  const fresh = [...(await sent())].filter(([name]) => !before.has(name))
  const nth = (name: string) => Number(/-(\d{1,2})\.png$/.exec(name)?.[1] ?? 1)
  fresh.sort(([a], [b]) => nth(a) - nth(b))
  return Promise.all(fresh.map(([, path]) => readFile(path)))
}

const markColor = (page: Page) =>
  page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement("i"))
    probe.className = "text-primary"
    const { color } = getComputedStyle(probe)
    probe.remove()
    return color
  })

const PARTS = {
  async lesson(url: string, task: string) {
    const seat = await visit(url, task, "/", false)
    const { page } = seat
    const m = tools(seat)
    await m.until("the lesson", async () => (await (await m.frame()).evaluate(() => document.title)).startsWith("Loss"))
    console.log(`  the page is at ${(await m.frame()).url()}`)
    const ready = await m.begin()
    const all = await m.box()
    await page.mouse.move(all.x + all.width / 2, all.y + all.height / 2)
    await page.mouse.wheel(0, 500)
    await page.waitForTimeout(400)
    check("the wheel scrolls the page while marking", (await m.rest()) === 500, await m.top())
    check("the page takes marks", ready)
    if (!ready) return seat
    check("and draws nothing", (await m.spots()).length === 0)
    await m.circle("#h2", undefined, 25)
    check("a drag draws", (await m.spots()).length === 1 && (await m.rest()) === 500)
    const first = await m.off(0, "#h2")
    await shot(page, "1-circle")
    await page.mouse.wheel(0, 300)
    await m.rest()
    await page.waitForTimeout(400)
    check("the mark moves with what it marks", m.near(first, await m.off(0, "#h2")) && (await m.top()) === 800, [first, await m.off(0, "#h2")])
    await shot(page, "2-scrolled")
    const from = await m.top()
    await page.keyboard.press("PageDown")
    await page.waitForTimeout(500)
    const paged = await m.rest()
    check("Page Down scrolls the page", paged > from + 300, [from, paged])
    check("the page's own shortcuts do not hear it", (await (await m.frame()).evaluate(() => Reflect.get(window, "keys").length)) === 0)
    await page.keyboard.press("PageUp")
    await page.waitForTimeout(500)
    await m.rest()
    if (kind === chromium) {
      const b = await m.box()
      const wide = await (await m.frame()).evaluate(() => innerWidth - document.documentElement.clientWidth)
      await page.mouse.move(b.x + b.width - 7, b.y + 300)
      await page.mouse.wheel(0, 40)
      await page.waitForTimeout(250)
      const was = await m.top()
      const long = await (await m.frame()).evaluate(() => document.documentElement.scrollHeight)
      const thumb = b.y + ((was + b.height / 2) / long) * b.height
      await m.drag([[b.x + b.width - 7, thumb], [b.x + b.width - 7, thumb + 60], [b.x + b.width - 7, thumb + 120]])
      check(`the scrollbar (${wide}px) drags the page and draws nothing`, (await m.rest()) > was + 200 && (await m.spots()).length === 1, [was, await m.top(), (await m.spots()).length])
    }

    await (await m.frame()).evaluate(() => document.querySelector("#log")!.scrollIntoView({ block: "center", behavior: "instant" }))
    await m.rest()
    await m.use("Box")
    const [lx, ly] = await m.middle("#l2")
    await m.drag([[lx - 120, ly - 16], [lx, ly], [lx + 60, ly + 16]])
    const inner = await m.off(1, "#l2")
    await page.mouse.move(lx, ly)
    await page.mouse.wheel(0, 60)
    await page.waitForTimeout(300)
    await m.rest("#log")
    check("a mark in a box that scrolls by itself moves with the box's content", (await m.top("#log")) === 60 && m.near(inner, await m.off(1, "#l2")), [inner, await m.off(1, "#l2"), await m.top("#log")])
    await page.mouse.wheel(0, 700)
    await page.waitForTimeout(300)
    await m.rest("#log")
    check("and is out of sight once its content is", (await m.spots())[1]?.hidden === true)

    await (await m.frame()).evaluate(() => document.querySelector("#inner")!.scrollIntoView({ block: "center", behavior: "instant" }))
    const [ix, iy] = await m.middle("#inner")
    await m.drag([[ix - 40, iy - 30], [ix + 40, iy + 30]])
    check("a frame inside the page can be drawn over", (await m.spots()).length === 3)
    await button(page, "Undo the last mark").click()
    check("Undo takes the last mark away", await m.until("undo", async () => (await m.spots()).length === 2))

    await (await m.frame()).evaluate(() => document.querySelector("#h9")!.scrollIntoView({ block: "center", behavior: "instant" }))
    await m.use("Text")
    const [tx, ty] = await m.middle("#h9")
    await page.mouse.click(tx, ty + 30)
    await page.keyboard.type("too small?", { delay: 30 })
    await page.keyboard.press("Enter")
    const word = (await m.spots()).findIndex((one) => one.text === "too small?")
    check("Text writes on the page", word >= 0, await m.spots())
    const written = await m.off(word, "#h9")
    await page.mouse.wheel(0, -140)
    await page.waitForTimeout(300)
    await m.rest()
    check("and the words move with it", m.near(written, await m.off(word, "#h9")))

    await m.use("Box")
    const b = await m.box()
    await m.drag([[b.x + 34, b.y + 12], [b.x + 180, b.y + 44]])
    const stuck = (await m.spots()).findIndex((one) => one.top >= 0 && one.bottom < 56)
    const held = await m.off(stuck, "#top")
    await page.mouse.move(b.x + 300, b.y + 300)
    await page.mouse.wheel(0, 200)
    await page.waitForTimeout(300)
    await m.rest()
    const after = (await m.spots()).findIndex((one) => one.top >= 0 && one.bottom < 56)
    check("a mark on a header that stays put stays with it", after >= 0 && m.near(held, await m.off(after, "#top")), held)

    await (await m.frame()).evaluate(() => {
      Reflect.set(window, "__before", true)
      location.reload()
    })
    await m.until("the page anew", async () => (await m.frame()).evaluate(() => !Reflect.get(window, "__before") && document.readyState === "complete"))
    check("the marks come back when the page reloads itself", await m.until("marks after a reload", async () => (await m.spots()).length === 4), (await m.spots()).length)
    await page.mouse.wheel(0, -100)
    await page.waitForTimeout(300)
    await m.rest()
    await (await m.frame()).evaluate(() => document.querySelector("#link")!.scrollIntoView({ block: "center", behavior: "instant" }))
    const [ax, ay] = await m.middle("#link")
    await m.drag([[ax - 60, ay - 8], [ax + 60, ay + 10]])
    await page.mouse.click(ax, ay)
    check("drawing on a link does not follow it", (await (await m.frame()).evaluate(() => location.pathname)).replace(/^\/__port\/[^/]+/, "") === "/" && (await m.spots()).length === 5, (await m.spots()).length)
    await (await m.frame()).evaluate(() => scrollTo({ top: 2600, behavior: "instant" }))
    await m.rest()
    await page.waitForTimeout(200)
    const place = [await m.top(), await m.top("#log")]
    const color = await markColor(page)
    const expected = await m.spots()
    const wide = await (await m.frame()).evaluate(() => document.documentElement.clientWidth)
    const pictures = await send(seat)
    const seen = await Promise.all(pictures.map((png) => marksIn(page, png, color)))
    check("each marked place has a picture of its own", pictures.length === 5 && new Set(pictures.map((png) => png.toString("base64"))).size === 5 && seen.every((one) => one.marked > 80), { seen, expected })
    check("a picture is the rows around its marks, across the page", seen.every((one) => Math.abs(one.width - wide) <= 1 && one.height >= 100 && one.height < b.height / 2), [seen, wide, b])
    check("the page is back where it was", m.near(place, [await m.top(), await m.top("#log")]), [place, await m.top(), await m.top("#log")])
    check("nothing is left in the page", await m.until("a clean page", async () => (await (await m.frame()).evaluate(() => document.querySelectorAll("[data-rove-marks]").length + document.adoptedStyleSheets.length)) === 0))
    if (SHOTS) for (const [i, png] of pictures.entries()) await writeFile(join(SHOTS, `${kind.name()}-sent-${i + 1}.png`), png)
    await page.waitForTimeout(800)
    return seat
  },

  async pictures(url: string, task: string) {
    let last: Seat | null = null
    const sentFrom = async (path: string, draw: (seat: Seat, m: ReturnType<typeof tools>) => Promise<void>) => {
      await last?.page.context().close()
      const seat = await visit(url, task, path, false)
      last = seat
      const m = tools(seat)
      await m.until("the page", async () => (await (await m.frame()).evaluate(() => document.readyState)) === "complete")
      await seat.page.waitForTimeout(300)
      await m.begin()
      await draw(seat, m)
      const [b, place, marks] = [await m.box(), await m.top(), await m.spots()]
      const tall = Math.max(...marks.map((one) => one.bottom)) - Math.min(...marks.map((one) => one.top)) + 192
      const wide = await (await m.frame()).evaluate(() => document.documentElement.clientWidth)
      const pictures = await send(seat)
      const color = await markColor(seat.page)
      const seen = await Promise.all(pictures.map((png) => marksIn(seat.page, png, color)))
      const header = await Promise.all(pictures.map((png) => marksIn(seat.page, png, "rgb(36, 86, 166)")))
      if (SHOTS) for (const [i, png] of pictures.entries()) await writeFile(join(SHOTS, `${kind.name()}-${path.slice(1) || "lesson"}-${seen.length}of-${i + 1}.png`), png)
      return { m, b, seen, tall, wide, header: header.reduce((sum, one) => sum + one.marked, 0), back: (await m.top()) === place }
    }
    const to = async (m: ReturnType<typeof tools>, sel: string) => {
      await (await m.frame()).evaluate((s) => document.querySelector(s)!.scrollIntoView({ block: "center", behavior: "instant" }), sel)
      await m.rest()
    }
    const chain = async (seat: Seat, m: ReturnType<typeof tools>, times: number, sel = "") => {
      for (let i = 0; i < times; i++) {
        const b = await m.box()
        await m.drag(Array.from({ length: 9 }, (_, n) => [b.x + 16 + (n % 2) * 3, b.y + 250 + n * 45] as const))
        if (i === times - 1) break
        await seat.page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
        await seat.page.mouse.wheel(0, 300)
        await seat.page.waitForTimeout(350)
        await m.rest(sel)
      }
    }
    const around = (height: number, tall: number) => height <= tall + 3 && height >= tall - 67
    const none = await sentFrom("/", async () => {})
    check("a page with no marks is sent whole", none.seen.length === 1 && Math.abs(none.seen[0]!.width / none.seen[0]!.height - none.b.width / none.b.height) < 0.05, none.seen)
    const far = await sentFrom("/", async (_, m) => {
      for (const sel of ["#h2", "#h11"]) {
        await to(m, sel)
        await m.circle(sel, [100, 24])
      }
    })
    check("two marks far apart are two pictures, without what lies between", far.seen.length === 2 && far.seen.every((one) => one.marked > 80 && one.height < far.b.height / 2) && far.back, far.seen)
    const long = await sentFrom("/", async (seat, m) => {
      await to(m, "#h3")
      await chain(seat, m, 5)
    })
    const one = long.seen[0]
    check("marks longer than the page are one long picture", long.seen.length === 1 && one !== undefined && one.height > long.b.height * 1.5 && around(one.height, long.tall) && Math.abs(one.width - long.wide) <= 1, [long.seen, long.tall, long.wide])
    check("the header that stays put is not in it, and the page is back where it was", long.header === 0 && none.header > 0 && long.back, [long.header, none.header])
    const pane = await sentFrom("/app", async (seat, m) => chain(seat, m, 4, "#pane"))
    const inner = await pane.m.rect("#pane")
    check("marks down a box that scrolls by itself are one long picture of that box", pane.seen.length === 1 && around(pane.seen[0]?.height ?? 0, pane.tall) && (pane.seen[0]?.width ?? 0) < inner.width && (pane.seen[0]?.width ?? 0) > inner.width - 20, [pane.seen, pane.tall, inner])
    const moving = await sentFrom("/moving", async (seat, m) => {
      await to(m, "#h5")
      await chain(seat, m, 4)
    })
    check("a part that keeps moving is never joined across", moving.seen.length > 1 && moving.seen.every((one) => one.marked > 80 && one.height <= moving.tall), [moving.seen, moving.tall])
    let stays = false
    const table = await sentFrom("/wide", async (seat, m) => {
      await to(m, "#wide")
      const [b, r] = [await m.box(), await m.rect("#wide")]
      await m.use("Text")
      await seat.page.mouse.click(b.x + r.left + 120, b.y + r.top + 2)
      await seat.page.keyboard.type("too wide")
      await seat.page.keyboard.press("Enter")
      stays = await m.until("the note", async () => (await m.spots()).some((one) => one.text === "too wide" && !one.hidden), 2000)
      await m.use("Pen")
      await chain(seat, m, 3)
    })
    check("a note at the top edge of a part that scrolls sideways stays, and goes in the same long picture", stays && table.seen.length === 1 && around(table.seen[0]?.height ?? 0, table.tall), [stays, table.seen, table.tall])
    const late = await sentFrom("/late", async (seat, m) => {
      await to(m, "#h3")
      await (await m.frame()).evaluate(() => Reflect.set(window, "late", scrollY + 500))
      await chain(seat, m, 6)
      await seat.page.mouse.wheel(0, -1500)
      await m.rest()
    })
    check("a button that shows up only after the page has scrolled does not split the long picture", late.seen.length === 1 && around(late.seen[0]?.height ?? 0, late.tall), [late.seen, late.tall])
    return last as unknown as Seat
  },

  async still(url: string, task: string) {
    const seat = await visit(url, task, "/", false)
    const m = tools(seat)
    await m.until("the page", async () => (await m.rect("#h2")).height > 0)
    await m.begin()
    await (await m.frame()).evaluate(() => document.querySelector("#h2")!.scrollIntoView({ block: "center", behavior: "instant" }))
    await m.rest()
    await m.circle("#h2", [100, 24])
    await seat.page.mouse.wheel(0, 2600)
    await m.rest()
    await seat.page.evaluate(() => Reflect.set(window, "__roveStill", true))
    const b = await m.box()
    const color = await markColor(seat.page)
    const toast = seat.page.getByText("1 of your marks did not get into the pictures").first()
    const [pictures, said] = await Promise.all([send(seat), toast.waitFor().then(() => true, () => false)])
    const seen = await Promise.all(pictures.map((png) => marksIn(seat.page, png, color)))
    check("a shared screen that stops changing still sends the whole view, and says a mark is missing", (await m.top()) > 2600 && seen.length === 1 && Math.abs(seen[0]!.height - b.height) <= 1 && said, [seen, b, said])
    return seat
  },

  async app(url: string, task: string) {
    const seat = await visit(url, task, "/app", false)
    const m = tools(seat)
    await m.until("the page", async () => (await m.rect("#pane")).height > 0)
    await m.begin()
    const [x, y] = await m.middle("#h2")
    await seat.page.mouse.move(x, y)
    await seat.page.mouse.wheel(0, 200)
    await seat.page.waitForTimeout(300)
    check("a page that only scrolls inside itself takes the wheel", (await m.rest("#pane")) === 200, await m.top("#pane"))
    await m.circle("#h2")
    const mark = await m.off(0, "#h2")
    await seat.page.keyboard.press("PageDown")
    await seat.page.waitForTimeout(400)
    check("and the keyboard, with its mark", (await m.rest("#pane")) > 500 && m.near(mark, await m.off(0, "#h2")), [await m.top("#pane"), mark, await m.off(0, "#h2")])
    if (kind === chromium) {
      const b = await m.box()
      const bar = await (await m.frame()).evaluate(() => {
        const pane = document.querySelector("#pane")!
        return { wide: pane.getBoundingClientRect().width - pane.clientWidth, tall: pane.clientHeight, long: pane.scrollHeight }
      })
      const was = await m.top("#pane")
      const [x, y] = [b.x + b.width - bar.wide / 2, b.y + 56 + ((was + bar.tall / 2) / bar.long) * bar.tall]
      await m.drag([[x, y], [x, y - 40], [x, y - 80]])
      const now = await m.rest("#pane")
      check(`a ${bar.wide}px scrollbar like Windows' drags the page and draws nothing`, bar.wide >= 14 && now < was - 100 && (await m.spots()).length === 1, [was, now, (await m.spots()).length])
    }
    await (await m.frame()).evaluate(() => (location.href = location.href.replace(/app$/, "dialog")))
    const fresh = await m.until("marks on the next page", async () => (await m.frame()).evaluate(() => Boolean(document.querySelector("#ask") && document.querySelector("[data-rove-marks]"))))
    check("marks do not follow to another page", fresh && (await m.spots()).length === 0, (await m.spots()).length)
    return seat
  },

  async dialog(url: string, task: string) {
    const seat = await visit(url, task, "/dialog", false)
    const m = tools(seat)
    await m.until("the dialog", async () => (await m.rect("#q")).height > 0)
    await m.begin()
    await m.circle("#q", [100, 20])
    const [x, y] = await m.middle("#q")
    await m.use("Text")
    await seat.page.mouse.click(x, y + 60)
    await seat.page.keyboard.type("why?")
    await seat.page.keyboard.press("Enter")
    const shown = await (await m.frame()).evaluate(() => [...document.querySelectorAll("[data-rove-marks]")].every((el) => el.closest("dialog") && el.matches(":popover-open")))
    check("an open dialog can be marked, above it", shown && (await m.spots()).length === 2, await m.spots())
    await shot(seat.page, "dialog")
    return seat
  },

  async touch(url: string, task: string) {
    const seat = await visit(url, task, "/", true)
    const { page } = seat
    const m = tools(seat)
    await m.until("the lesson", async () => (await m.rect("#h2")).height > 0)
    await m.begin()
    const b = await m.box()
    const cdp = kind === chromium ? await page.context().newCDPSession(page) : null
    type Touch = readonly [type: "touchStart" | "touchMove" | "touchEnd", points: readonly (readonly [number, number])[]]
    const touches = async (steps: readonly Touch[]) => {
      if (cdp) {
        for (const [type, points] of steps) {
          await cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], id) => ({ x: b.x + x, y: b.y + y, id })) })
          if (type === "touchMove" && steps.length > 1) await page.waitForTimeout(16)
        }
        return
      }
      await (await m.frame()).evaluate(async (steps) => {
        for (const [type, points] of steps) {
          const held = (Reflect.get(window, "__held") ?? []) as [number, number][]
          const fire = (kind: string, [x, y]: readonly [number, number], id: number) =>
            document.elementFromPoint(x, y)?.dispatchEvent(new PointerEvent(kind, { bubbles: true, cancelable: true, composed: true, pointerType: "touch", pointerId: id + 5, isPrimary: id === 0, clientX: x, clientY: y }))
          if (type === "touchStart") points.forEach((p, i) => i >= held.length && fire("pointerdown", p, i))
          if (type === "touchMove") points.forEach((p, i) => fire("pointermove", p, i))
          if (type === "touchEnd") held.forEach((p, i) => i >= points.length && fire("pointerup", p, i))
          Reflect.set(window, "__held", points)
          if (type === "touchMove" && steps.length > 1) await new Promise((next) => setTimeout(next, 16))
        }
      }, steps)
    }
    const touch = (...one: Touch) => touches([one])
    const at = 420
    await touch("touchStart", [[120, at]])
    await touch("touchStart", [[120, at], [240, at]])
    for (let i = 1; i <= 15; i++) {
      await touch("touchMove", [[120, at - i * 20], [240, at - i * 20]])
      await page.waitForTimeout(16)
    }
    await page.waitForTimeout(150)
    await touch("touchEnd", [[240, at - 300]])
    await touch("touchEnd", [])
    const gone = await m.rest()
    check(`two fingers scroll the page (${cdp ? "real touch" : "made-up pointer events"})`, Math.abs(gone - 300) <= 30 && (await m.spots()).length === 0, [gone, (await m.spots()).length])
    await touch("touchStart", [[60, 300]])
    for (let i = 1; i <= 10; i++) await touch("touchMove", [[60 + i * 15, 300 + (i % 2) * 20]])
    await touch("touchEnd", [])
    check("one finger draws and scrolls nothing", (await m.spots()).length === 1 && (await m.rest()) === gone, [(await m.spots()).length, await m.top()])
    const mark = (await m.spots())[0]!
    await touch("touchStart", [[120, at]])
    await touch("touchStart", [[120, at], [240, at]])
    const flick = Array.from({ length: 6 }, (_, i): Touch => ["touchMove", [[120, at - (i + 1) * 25], [240, at - (i + 1) * 25]]])
    await touches([...flick, ["touchEnd", [[240, at - 150]]], ["touchEnd", []]])
    await m.until("the flick", async () => (await m.top()) > gone + 160)
    const now = await m.rest()
    const later = (await m.spots())[0]!
    check("a flick keeps going a little, and the mark goes along", now > gone + 160 && Math.abs(mark.top - later.top - (now - gone)) <= 1, [gone, now, mark.top, later.top])
    await shot(page, "phone")
    return seat
  },

  async closed(_: string, task: string) {
    const seat = await visit((bridge as Bridge).url, task, "/", false)
    const { page } = seat
    await page.waitForTimeout(1500)
    await button(page, "Mark up this page").click()
    const b = (await seat.at.boundingBox())!
    await page.mouse.move(b.x + 200, b.y + 200)
    await page.mouse.wheel(0, 300)
    const said = page.getByText("This page can't scroll while you mark it up")
    check("a page Rove cannot reach into says that it will not scroll", await said.waitFor().then(() => true, () => false))
    await page.mouse.down()
    await page.mouse.move(b.x + 300, b.y + 260, { steps: 4 })
    await page.mouse.up()
    check("it can still be drawn on", (await page.locator("section[data-kind='browser'] svg path[d*='L']").filter({ visible: true }).count()) > 0)
    await shot(page, "no-channel")
    await button(page, "Stop marking").click()
    await page.mouse.move(b.x + 200, b.y + 200)
    await page.mouse.wheel(0, 300)
    await page.waitForTimeout(500)
    const frame = page.frames().find((one) => one.url().startsWith(lessonAt("/")))
    check("and scrolls again once marking stops", ((await frame?.evaluate(() => scrollY)) ?? 0) > 0)
    return seat
  },
} as const

try {
  const roveDir = join(REPO, "packages/rove")
  const version = JSON.parse(await readFile(join(roveDir, "package.json"), "utf8")).version as string
  home = await seedHome("full", root, roveDir, version, undefined, `node ${join(import.meta.dirname, "away/claude.mjs")}`)
  const tasks = (api(home, ["list"]) as { tasks: { id: string; title: string }[] }).tasks
  const task = tasks.find((t) => t.title === "Fix login redirect loop")?.id as string
  bridge = await startBridge(home)
  hop = hopFrom(Number(new URL(bridge.url).port))
  const port = await new Promise<number>((done) => hop?.listen(0, "127.0.0.1", () => done((hop?.address() as { port: number }).port)))
  const token = (await readFile(join(home.home, ".rove", "bridge", "token"), "utf8")).trim()
  const url = `http://localhost:${port}/#token=${token}`
  browser = await kind.launch(kind === chromium ? { ...(process.env.ROVE_MARKUP_REAL_CAPTURE ? { channel: "chromium" } : {}), ignoreDefaultArgs: ["--hide-scrollbars"], args: ["--auto-accept-this-tab-capture"] } : {})
  for (const name of matching(Object.keys(PARTS) as (keyof typeof PARTS)[], process.env.ROVE_MARKUP_ONLY, (one, asked) => one === asked)) {
    const context = await PARTS[name](url, task).then(
      (seat) => seat.page.context(),
      async (err: Error) => {
        check(`${name} finished`, false, (err.stack ?? err.message).split("\n").slice(0, 6).join(" | "))
        const page = browser?.contexts().at(-1)?.pages().at(-1)
        if (page) await shot(page, `failed-${name}`)
        return page?.context()
      },
    )
    await context?.close()
  }
} catch (err) {
  failures.push(err instanceof Error ? (err.stack ?? err.message) : String(err))
} finally {
  clearTimeout(late)
  await browser?.close()
  hop?.close()
  if (bridge) await stopBridge(bridge)
  if (home) stopHome(home)
  lesson.stop(true)
  for (const problem of await release(root, false)) console.log(`cleanup: ${problem}`)
}
if (failures.length > 0) {
  console.error(`${failures.length} failed:\n${failures.map((f) => `  ${f}`).join("\n")}`)
  process.exit(1)
}
console.log("markup: all steps passed")
process.exit(0)
