import { chromium, type Page } from "playwright-core"
import { type App, atMost, launch, sleep, until } from "./app.ts"
import { type Backend, PLAIN_CHAT } from "./backend.ts"
import { row } from "./probe.ts"
import type { Report } from "./report.ts"

const THREAD = `document.querySelector('[data-tp-part="transcript-thread"]')`
const BOX = `(() => {
  const el = [...document.querySelectorAll("textarea")].find((el) => el.placeholder && el.getBoundingClientRect().width > 100)
  const r = el?.getBoundingClientRect()
  return r ? [r.left + 60, r.top + r.height / 2] : null
})()`
const ASKED = "selection stream 3s see [the docs](https://example.com/a?b=1&c=2)"
const WHOLE = `${THREAD}?.textContent.includes("selection stream") && ${THREAD}.textContent.includes("keep the comparison strict")`

/** Selects from the start of one element's text to the end of another's. */
const select = (from: string, to: string) => `(() => {
  const thread = ${THREAD}
  const texts = (el) => [...el.childNodes].flatMap((n) => (n.nodeType === 3 ? (n.length ? [n] : []) : texts(n)))
  const a = texts(${from})[0], b = texts(${to}).at(-1)
  getSelection().setBaseAndExtent(a, 0, b, b.length)
  return getSelection().toString()
})()`
const all = (selector: string, starts = "") =>
  `[...thread.querySelectorAll("${selector}")].filter((el) => el.textContent.startsWith(${JSON.stringify(starts)}))`
const last = (selector: string, starts = "") => `${all(selector, starts)}.at(-1)`
// The reply that ends in the last list item, not a later one still unfinished.
const opening = `${all("p", "I traced")}.filter((el) => el.compareDocumentPosition(${last("li")}) & 4).at(-1)`
const RANGES: Record<string, [string, string]> = {
  "a whole reply": [opening, last("li")],
  "a question and its reply": [last("p, div", "selection stream"), last("li")],
  "part of a table": [last("td", "7"), last("td", "2 ms")],
  "a code block": [last("pre"), last("pre")],
}

// The HTML a browser copies carries styles: only the elements and their links are compared.
const SHAPE = `(html) => {
  const kept = /^(p|h[1-6]|ul|ol|li|pre|code|blockquote|table|tbody|thead|tr|td|th|strong|b|em|i|del|s|a|br)$/
  const walk = (node) => [...node.childNodes].map((c) => {
    if (c.nodeType === 3) return c.data
    if (c.nodeType !== 1) return ""
    const name = c.localName, inner = walk(c)
    if (!kept.test(name)) return inner
    const href = c.getAttribute("href")
    return "<" + name + (href ? " " + href : "") + ">" + inner + "</" + name + ">"
  }).join("")
  return walk(new DOMParser().parseFromString(html, "text/html").body)
}`

interface Copied {
  text: string
  html: string
}

async function browserPage(url: string) {
  const browser = await chromium.launch({ channel: "chrome", headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, bypassCSP: true })
  await page.goto(url)
  return { browser, page }
}

// Dragging a selection hands out what Copy would, without touching the system's clipboard.
async function browserCopy(page: Page): Promise<Copied> {
  const [x, y] = (await page.evaluate(`(() => {
    const range = getSelection().getRangeAt(0)
    range.startContainer.parentElement.scrollIntoView({ block: "center" })
    const r = range.getClientRects()[0]
    window.__dragged = null
    document.addEventListener("dragstart", (e) => {
      window.__dragged = { text: e.dataTransfer.getData("text/plain"), html: e.dataTransfer.getData("text/html") }
      e.preventDefault()
    }, { capture: true, once: true })
    return [r.left + Math.min(20, r.width / 2), r.top + r.height / 2]
  })()`)) as [number, number]
  await page.mouse.move(x, y)
  await page.mouse.down()
  await sleep(400)
  await page.mouse.move(x + 60, y + 30, { steps: 8 })
  await page.mouse.up()
  return (await page.evaluate("window.__dragged")) as Copied
}

async function ourCopy(app: App): Promise<Copied> {
  await app.ev(`(globalThis.__clipHtml = null)`)
  await app.press("Cmd+C")
  await sleep(300)
  await app.ev(`__host("clip-html", "")`)
  const html = await until("the copied HTML", () => app.ev("globalThis.__clipHtml"))
  return { text: await app.ev("navigator.clipboard.readText()"), html: html as string }
}

async function openChat(click: (x: number, y: number) => Promise<unknown>, ev: (script: string) => Promise<any>) {
  await click(...((await until("the chat's row", () => ev(row(PLAIN_CHAT)))) as [number, number]))
  await sleep(1200)
}

export async function checkSelection(report: Report, backend: Backend) {
  const app = await launch({ ROVE_MYGO_URL: backend.url })
  const { browser, page } = await browserPage(backend.url)
  try {
    await openChat(app.click, app.ev)
    if (!(await app.ev(WHOLE))) {
      await app.click(...((await until("the text box", () => app.ev(BOX))) as [number, number]))
      await app.input({ type: "text", text: ASKED })
      await app.press("Enter")
      await until("the reply", () => app.ev(WHOLE))
      await sleep(3500)
    }
    await openChat((x, y) => page.mouse.click(x, y), (script) => page.evaluate(script))
    await until("the reply in Chromium", () => page.evaluate(WHOLE))
    await copies(report, app, page)
    await streamed(report, app, page)
  } finally {
    await app.close()
    await atMost(5000, browser.close())
  }
}

async function copies(report: Report, app: App, page: Page) {
  const shape = async (html: string) => (await page.evaluate(`(${SHAPE})(${JSON.stringify(html)})`)) as string
  for (const [name, [from, to]] of Object.entries(RANGES)) {
    await page.evaluate(select(from, to))
    const theirs = await browserCopy(page)
    await app.ev(select(from, to))
    await sleep(200)
    const read = await app.ev("getSelection().toString()")
    const ours = await ourCopy(app)
    const [a, b] = [await shape(theirs.html), await shape(ours.html)]
    report.add(`selection: ${name}, copied text`, ours.text === theirs.text && read === theirs.text, diff(theirs.text, ours.text, read))
    report.add(`selection: ${name}, copied HTML`, a === b, diff(a, b))
  }
}

const diff = (want: string, ...got: string[]) =>
  got.every((x) => x === want) ? "" : `${JSON.stringify(want)} is ${got.map((x) => JSON.stringify(x)).join(" and ")}`

// The last text of the reply being written: a line of its code block, while more of it is coming.
const GROWING = `(() => {
  const code = [...${THREAD}.querySelectorAll("pre code")].at(-1)
  const node = code?.firstChild
  return node && ${THREAD}.textContent.endsWith(code.textContent + "") && node.length > 12 && node.length < 100 ? node : null
})()`
const OLDER = `[...${THREAD}.querySelectorAll("p")].find((el) => el.textContent.startsWith("I traced")).firstChild`
const STREAMED: Record<string, [string, string]> = {
  "in the line being written": ["growing", "growing"],
  "in an older paragraph": ["older", "older"],
  "from an older paragraph into the line being written": ["older", "growing"],
}

async function streamed(report: Report, app: App, page: Page) {
  const sides = {
    theirs: {
      ev: (script: string) => page.evaluate(script) as Promise<any>,
      send: async (text: string) => {
        await page.mouse.click(...((await until("the text box in Chromium", () => page.evaluate(BOX))) as [number, number]))
        await page.keyboard.type(text)
        await page.keyboard.press("Enter")
      },
    },
    ours: {
      ev: app.ev,
      send: async (text: string) => {
        await app.click(...((await until("the text box", () => app.ev(BOX))) as [number, number]))
        await app.input({ type: "text", text })
        await app.press("Enter")
      },
    },
  }
  for (const [name, [from, to]] of Object.entries(STREAMED)) {
    const seen: string[] = []
    for (const [who, side] of Object.entries(sides)) {
      const length = await side.ev(`${THREAD}.textContent.length`)
      await side.send("stream 5s")
      await until("the code block being written", () =>
        side.ev(`${THREAD}.textContent.length > ${length} + 60 && !!(${GROWING})`),
      ).catch(async (error) => {
        const tail = await side.ev(`JSON.stringify([${THREAD}.textContent.length - ${length}, ${THREAD}.textContent.slice(-200)])`)
        throw new Error(`${error.message} (${who}: ${tail})`)
      })
      await side.ev(`(() => {
        const growing = ${GROWING}, older = ${OLDER}
        getSelection().setBaseAndExtent(${from}, 2, ${to}, 10)
        window.__selected = getSelection().toString()
      })()`)
      // Sampled while the reply is still being written, the same distance further on. When it ends,
      // rove-web may or may not build the whole row anew, which moves the ends in either app.
      const selected = await side.ev(`${THREAD}.textContent.length`)
      await until("the reply past its code block", () => side.ev(`${THREAD}.textContent.length > ${selected} + 250`))
      seen.push(
        await side.ev(`(() => {
          const s = getSelection()
          return JSON.stringify({ kept: s.toString() === window.__selected, empty: s.isCollapsed, ends: s.toString().slice(-40) })
        })()`),
      )
      let drawn = -1
      await until("the reply written", async () => {
        const now = await side.ev(`${THREAD}.textContent.length`)
        if (now === drawn) return true
        drawn = now
        await sleep(2500)
        return false
      })
    }
    report.add(`selection: ${name}, as the reply goes on`, seen[0] === seen[1], diff(seen[0]!, seen[1]!))
  }
}
