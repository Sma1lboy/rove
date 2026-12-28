import { readdirSync, writeFileSync } from "node:fs"
import { type Page, chromium } from "playwright-core"
import { type App, atMost, launch, sleep, until } from "./app.ts"
import { type Backend, PLAIN_CHAT } from "./backend.ts"
import { find, row } from "./probe.ts"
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
    await openChat(
      (x, y) => page.mouse.click(x, y),
      (script) => page.evaluate(script),
    )
    await until("the reply in Chromium", () => page.evaluate(WHOLE))
    await copies(report, app, page)
    await streamed(report, app, page)
    const sides = [ourHands(app), browserHands(page)] as const
    await clicks(report, ...sides)
    await draggedUp(report, ...sides)
    await documentPage(report, backend, ...sides)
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
    report.add(
      `selection: ${name}, copied text`,
      ours.text === theirs.text && read === theirs.text,
      diff(theirs.text, ours.text, read),
    )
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
        await page.mouse.click(
          ...((await until("the text box in Chromium", () => page.evaluate(BOX))) as [number, number]),
        )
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
        const tail = await side.ev(
          `JSON.stringify([${THREAD}.textContent.length - ${length}, ${THREAD}.textContent.slice(-200)])`,
        )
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

interface Hands {
  ev(script: string): Promise<any>
  click(x: number, y: number, times?: number): Promise<unknown>
  down(x: number, y: number): Promise<unknown>
  move(x: number, y: number): Promise<unknown>
  up(x: number, y: number): Promise<unknown>
  type(text: string): Promise<unknown>
  press(key: string): Promise<unknown>
}

const ourHands = (app: App): Hands => ({
  ev: app.ev,
  click: (x, y, clicks = 1) => app.input({ type: "click", x, y, clicks }),
  down: (x, y) => app.input({ type: "pointerDown", x, y }),
  move: (x, y) => app.input({ type: "pointerMove", x, y }),
  up: (x, y) => app.input({ type: "pointerUp", x, y }),
  type: (text) => app.input({ type: "text", text }),
  press: (key) => app.press(key),
})

const browserHands = (page: Page): Hands => ({
  ev: (script) => page.evaluate(script),
  click: (x, y, clickCount = 1) => page.mouse.click(x, y, { clickCount }),
  down: async (x, y) => {
    await page.mouse.move(x, y)
    await page.mouse.down()
  },
  move: (x, y) => page.mouse.move(x, y),
  up: () => page.mouse.up(),
  type: (text) => page.keyboard.type(text),
  press: (key) => page.keyboard.press(key === "Cmd+Enter" ? "Meta+Enter" : key),
})

const centre = (element: string) => `(() => {
  const r = (${element})?.getBoundingClientRect()
  return r?.width ? [r.left + r.width / 2, r.top + r.height / 2] : null
})()`
const clickOn = async (side: Hands, what: string, script: string) => {
  await side.click(...((await until(what, () => side.ev(script))) as [number, number]))
  await sleep(1200)
}

// The paragraph of the last reply, and where the middle of "path" is drawn in it.
const PARAGRAPH = `[...${THREAD}.querySelectorAll("p")].filter((el) => el.textContent.startsWith("I traced")).at(-1)`
const WORD = `(() => {
  const p = ${PARAGRAPH}
  p.scrollIntoView({ block: "center" })
  const texts = [], walk = (node) => (node.nodeType === 3 ? texts.push(node) : [...node.childNodes].forEach(walk))
  walk(p)
  const node = texts.find((t) => t.textContent.includes("path")), at = node.textContent.indexOf("path")
  const range = document.createRange()
  range.setStart(node, at)
  range.setEnd(node, at + 4)
  const r = range.getBoundingClientRect()
  return [r.left + r.width / 2, r.top + r.height / 2]
})()`
// Each highlighted line: the middle of its height, its left and its right, from the paragraph's corner.
const LINES = `(() => {
  const p = ${PARAGRAPH}.getBoundingClientRect(), lines = []
  for (const r of getSelection().rangeCount ? getSelection().getRangeAt(0).getClientRects() : []) {
    if (!r.width) continue
    const y = r.top + r.height / 2 - p.top
    const line = lines.find((l) => Math.abs(l[0] - y) < 8)
    if (line) [line[1], line[2]] = [Math.min(line[1], r.left - p.left), Math.max(line[2], r.right - p.left)]
    else lines.push([y, r.left - p.left, r.right - p.left])
  }
  return lines
})()`
const QUOTE_AT = `(() => {
  const button = document.querySelector("[data-quote-selection]"), p = ${PARAGRAPH}.getBoundingClientRect()
  const r = button?.dataset.open === "true" && button.getBoundingClientRect()
  return r ? [r.left - p.left, r.top - p.top] : null
})()`

const within = (a: number[], b: number[], by: number) =>
  a.length === b.length && a.every((x, i) => Math.abs(x - b[i]!) <= by)

async function clicks(report: Report, ours: Hands, theirs: Hands) {
  const seen = []
  for (const side of [theirs, ours]) {
    await openChat(side.click, side.ev)
    const [x, y] = (await side.ev(WORD)) as [number, number]
    await sleep(500)
    const picked: Record<string, any> = {}
    for (const times of [2, 3]) {
      await side.click(x, 5)
      for (let i = 1; i <= times; i++) await side.click(x, y, i)
      await sleep(800)
      picked[times] = (await side.ev("getSelection().toString()")).trim()
      picked[`lines ${times}`] = await side.ev(LINES)
      picked[`button ${times}`] = await until("the quote button", () => side.ev(QUOTE_AT), 5000)
      await sleep(600)
    }
    seen.push(picked)
  }
  const [a, b] = seen as [Record<string, any>, Record<string, any>]
  for (const [times, name] of [
    [2, "a double click"],
    [3, "a triple click"],
  ] as const) {
    report.add(`selection: ${name} selects`, a[times] === b[times], diff(a[times], b[times]))
    const [x, y] = [a[`lines ${times}`], b[`lines ${times}`]] as number[][][]
    // Where a line wraps, Chromium also highlights the space it wrapped at; MyGo stops at the word.
    const same =
      x!.length === y!.length &&
      x!.every((line, i) => {
        const [mid, left, right] = y![i]!
        const space = i < x!.length - 1 ? 6 : 3
        return within(line.slice(0, 2), [mid!, left!], 3) && right! <= line[2]! + 3 && right! >= line[2]! - space
      })
    report.add(`selection: ${name}, the highlighted lines`, same, `${JSON.stringify(x)} is ${JSON.stringify(y)}`)
    const [p, q] = [a[`button ${times}`], b[`button ${times}`]] as number[][]
    report.add(`selection: ${name}, the quote button`, within(p!, q!, 3), `${p} is ${q}`)
  }
}

const LOADED = `Number(${THREAD}.textContent.match(/\\[M(\\d+)\\]/)?.[1])`

// Held above the list's top, a drag scrolls up and into messages loaded on the way.
async function draggedUp(report: Report, ours: Hands, theirs: Hands) {
  const seen = []
  for (const side of [theirs, ours]) {
    await clickOn(side, "the long chat's row", row("Yuzu"))
    const [top, first] = (await side.ev(`(() => {
      const thread = ${THREAD}
      thread.scrollTop = 600
      return [thread.getBoundingClientRect().top, ${LOADED}]
    })()`)) as [number, number]
    await sleep(1000)
    const [x, y] = (await side.ev(`(() => {
      const t = ${THREAD}.getBoundingClientRect()
      const r = [...${THREAD}.querySelectorAll("p")].filter((el) => el.textContent.startsWith("This"))
        .map((el) => el.getBoundingClientRect()).find((r) => r.top > t.top + 150 && r.bottom < t.bottom - 250)
      return [r.left + 200, r.top + r.height / 2]
    })()`)) as [number, number]
    await side.down(x, y)
    for (const to of [y - 50, top + 40, top - 30]) await side.move(x, to)
    await until("older messages", async () => (await side.ev(LOADED)) < first, 15_000)
    for (let i = 0; i < 4; i++) {
      await sleep(300)
      await side.move(x + (i % 2), top - 30)
    }
    await side.up(x, top - 30)
    await sleep(500)
    seen.push(
      (await side.ev(`(() => {
        const text = getSelection().toString()
        return JSON.stringify({ reachedOlder: Number(text.match(/\\[M(\\d+)\\]/)?.[1]) < ${first} + 40, long: text.length > 800 })
      })()`)) as string,
    )
  }
  report.add(
    "selection: dragged up into older messages",
    seen[0] === seen[1] && seen[0]!.includes("true"),
    diff(seen[0]!, seen[1]!),
  )
}

const NOTE =
  "# Refund notes\n\nThe handler reads the clock **twice**.\n\n- pass now down\n- keep the comparison strict\n"
const ITEMS = `[...document.querySelectorAll("[data-doc-text] li")]`
const SCREEN = "globalThis.__terminal?.snapshot() ?? ''"
const label = (name: string) => centre(`document.querySelector('[aria-label="${name}"]')`)

async function documentPage(report: Report, backend: Backend, ours: Hands, theirs: Hands) {
  const openFiles = async (side: Hands) => {
    await clickOn(side, "the session's row", row("Tidy the README"))
    await clickOn(side, "Files", label("Files"))
  }
  await openFiles(theirs)
  if (!(await theirs.ev(find("notes.md")))) {
    await clickOn(theirs, "New document", label("New document"))
    await theirs.type("notes")
    await theirs.press("Enter")
    await sleep(1500)
  }
  const file = await until("the document's file", () =>
    readdirSync(backend.root, { recursive: true }).find((path) => String(path).endsWith("/notes.md")),
  )
  writeFileSync(`${backend.root}/${file}`, NOTE)
  const seen = []
  for (const side of [theirs, ours]) {
    // A document just made opens in the editor; after a reload it is read, which is what is quoted from.
    if (side === theirs)
      await side.ev(`setTimeout(() => (localStorage.removeItem("rove.web.docEditing"), location.reload()))`)
    if (side === theirs) await sleep(2000)
    await openFiles(side)
    await clickOn(side, "the document", find("notes.md"))
    const drag = async () => {
      const [x, y, u, v] = (await until("the list", () =>
        side.ev(`(() => {
          const [a, b] = ${ITEMS}.map((li) => li.getBoundingClientRect())
          return b?.width ? [a.left + 1, a.top + a.height / 2, b.left + 240, b.top + b.height / 2] : null
        })()`),
      )) as number[]
      await side.down(x!, y!)
      await side.move(u!, v!)
      await side.up(u!, v!)
      await sleep(800)
      return (await side.ev("getSelection().toString()")) as string
    }
    const text = await drag()
    await clickOn(side, "the note button", centre(`document.querySelector("[data-note-selection]")`))
    await side.type("needs a test")
    await side.press("Cmd+Enter")
    await sleep(800)
    const note = (await side.ev(
      `JSON.stringify(Object.values(JSON.parse(localStorage.getItem("rove.web.docNotes") ?? "{}")).flat().map((n) => [n.text, n.from, n.to, n.body]))`,
    )) as string
    await drag()
    await clickOn(side, "the quote button", centre(`document.querySelector("[data-quote-selection]")`))
    seen.push({ text, note })
  }
  const [a, b] = seen as [{ text: string; note: string }, { text: string; note: string }]
  report.add("selection: in a document, text", a.text === b.text, diff(a.text, b.text))
  report.add(
    "selection: in a document, a note",
    a.note === b.note && b.note.includes("needs a test"),
    diff(a.note, b.note),
  )
  // Both quotes reach the one terminal of the session.
  const quoted = await until(
    "both quotes in the terminal",
    async () => ((await ours.ev(SCREEN)) as string).split("notes.md:5-6").length > 2,
    10_000,
  ).then(
    () => true,
    () => false,
  )
  report.add("selection: in a document, quoted into the session", quoted, quoted ? "" : await ours.ev(SCREEN))
}
