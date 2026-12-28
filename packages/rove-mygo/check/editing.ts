import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { chromium } from "playwright-core"
import { asciiOnly, bundle } from "../scripts/bundle-js.ts"
import { BUILD } from "../scripts/paths.ts"
import { atMost, launch, sleep, until } from "./app.ts"
import type { Report } from "./report.ts"

const DIR = resolve(BUILD, "editing")

interface Side {
  ev(script: string): Promise<any>
  click(x: number, y: number, times?: number): Promise<unknown>
  drag(from: number[], to: number[]): Promise<unknown>
  type(text: string): Promise<unknown>
  press(key: string): Promise<unknown>
  compose(text: string): Promise<unknown>
  commit(text: string): Promise<unknown>
  paste(text: string, html?: string): Promise<unknown>
  close(): Promise<unknown>
  errors?(): string[]
}

async function build() {
  mkdirSync(DIR, { recursive: true })
  const [ours, theirs] = await Promise.all([
    bundle("check/editor-page-native.tsx", true),
    bundle("check/editor-page.tsx", false),
  ])
  writeFileSync(resolve(DIR, "demo.js"), asciiOnly(ours.code))
  writeFileSync(resolve(DIR, "chromium.js"), theirs.code)
  writeFileSync(resolve(DIR, "chromium.html"), readFileSync(resolve(BUILD, "js/chromium.html")))
}

const pasting = (text: string, html = "") => `(() => {
  const data = new DataTransfer()
  data.setData("text/plain", ${JSON.stringify(text)})
  if (${JSON.stringify(html)}) data.setData("text/html", ${JSON.stringify(html)})
  document.activeElement.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }))
})()`

async function browserSide(): Promise<Side> {
  const browser = await chromium.launch({ channel: "chrome", headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 868 }, colorScheme: "dark" })
  await page.goto(`file://${resolve(DIR, "chromium.html")}`)
  const cdp = await page.context().newCDPSession(page)
  return {
    ev: (script) => page.evaluate(script),
    click: (x, y, times = 1) => page.mouse.click(x, y, { clickCount: times }),
    drag: async ([x, y], [u, v]) => {
      await page.mouse.move(x!, y!)
      await page.mouse.down()
      await page.mouse.move(u!, v!, { steps: 5 })
      await page.mouse.up()
    },
    type: (text) => page.keyboard.type(text),
    press: (key) => page.keyboard.press(key.replace("Cmd", "Meta")),
    compose: (text) =>
      cdp.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length }),
    commit: (text) => cdp.send("Input.insertText", { text }),
    paste: (text, html) => page.evaluate(pasting(text, html)),
    close: () => atMost(5000, browser.close()),
  }
}

async function ourSide(): Promise<Side> {
  const app = await launch({ ROVE_MYGO_JS: DIR })
  const point = (type: string, x: number, y: number, clicks = 1) => ({ type, x, y, clicks })
  return {
    ev: app.ev,
    click: async (x, y, times = 1) => {
      for (let n = 1; n <= times; n++) await app.input(point("pointerDown", x, y, n), point("pointerUp", x, y, n))
    },
    drag: async ([x, y], [u, v]) => {
      await app.input(point("pointerDown", x!, y!))
      for (let i = 1; i <= 5; i++)
        await app.input(point("pointerMove", x! + ((u! - x!) * i) / 5, y! + ((v! - y!) * i) / 5))
      await app.input(point("pointerUp", u!, v!))
    },
    type: app.type,
    press: (key) => app.press(key.replace("Arrow", "")),
    compose: (text) => app.input({ type: "compose", text }),
    commit: (text) => app.input({ type: "text", text }),
    paste: (text, html) => app.ev(pasting(text, html)),
    close: app.close,
    errors: () => app.log().split("\n").filter((line) => /error/i.test(line)),
  }
}

const EDITOR = `document.querySelector(".ProseMirror, .cm-content")`
const spot = (needle: string, after = 0) => `(() => {
  const walk = document.createTreeWalker(${EDITOR}, NodeFilter.SHOW_TEXT)
  while (walk.nextNode()) {
    const node = walk.currentNode, at = node.data.indexOf(${JSON.stringify(needle)})
    if (at < 0) continue
    const range = document.createRange()
    range.setStart(node, at + ${after})
    range.setEnd(node, at + ${after} + 1)
    const r = range.getBoundingClientRect()
    return [r.left + 1, r.top + r.height / 2]
  }
  return null
})()`
const STATE = `(() => {
  const selection = getSelection(), { focusNode: node, focusOffset: at } = selection
  const editor = ${EDITOR}
  const line = (node?.nodeType === 3 ? node.parentElement : node)?.closest("p,h1,h2,h3,li,td,th,pre,.cm-line")
  let before = ""
  if (line && node) {
    const range = document.createRange()
    range.setStart(line, 0)
    range.setEnd(node, at)
    before = range.toString()
  }
  return {
    text: [...editor.children].map((el) => el.textContent).join("\\n"),
    line: line?.textContent, before, picked: selection.isCollapsed ? "" : selection.toString().replace(/\\s+/g, ""),
    focused: document.activeElement === editor,
  }
})()`

type Step = [what: string, act: (side: Side) => Promise<unknown>]

const at = async (side: Side, needle: string, after = 0) =>
  (await until(needle, () => side.ev(spot(needle, after)), 4000)) as [number, number]
const click =
  (needle: string, after = 0, times = 1) =>
  async (side: Side) =>
    side.click(...(await at(side, needle, after)), times)
const press =
  (...keys: string[]) =>
  async (side: Side) => {
    for (const key of keys) {
      await side.press(key)
      await sleep(30)
    }
  }
const type = (text: string) => (side: Side) => side.type(text)

const SHARED: Step[] = [
  ["click into a word", click("Release plan", 3)],
  ["letters", type("abc ")],
  ["an input method composes", async (side) => {
    await side.compose("ni")
    await sleep(50)
    await side.compose("ni hao")
  }],
  ["and commits", (side) => side.commit("你好")],
  ["Backspace takes one character", press("Backspace")],
  ["Option Backspace takes a word", press("Alt+Backspace")],
  ["left and right", press("ArrowRight", "ArrowRight", "ArrowLeft")],
  ["Option left and right", press("Alt+ArrowRight", "Alt+ArrowRight", "Alt+ArrowLeft")],
  ["Command right", press("Cmd+ArrowRight")],
  ["down two lines", press("ArrowDown", "ArrowDown")],
  ["up a line", press("ArrowUp")],
  ["Command left", press("Cmd+ArrowLeft")],
  ["Shift selects", press("Shift+ArrowRight", "Shift+ArrowRight", "Shift+ArrowRight")],
  ["typing replaces it", type("Z")],
  ["double click", click("everyone", 3, 2)],
  ["an input method replaces it", async (side) => {
    await side.compose("da")
    await side.commit("大家")
  }],
  ["undo", press("Cmd+z")],
  ["redo", press("Cmd+Shift+z")],
  ["triple click", click("Nothing merges", 3, 3)],
  ["Delete", press("Delete")],
  ["letters where it was", type("Quote")],
  ["Enter in a word", async (side) => {
    await click("Round trip", 5)(side)
    await side.press("Enter")
  }],
  ["Backspace joins them again", press("Backspace")],
  ["dragged over two lines", async (side) => side.drag(await at(side, "trip every", 2), await at(side, "Chinese", 3))],
  ["typed over two lines", type("over")],
  ["two lines pasted", (side) => side.paste("one\ntwo")],
  ["composition over a selection", async (side) => {
    await press("Shift+ArrowLeft", "Shift+ArrowLeft")(side)
    await side.compose("zhong")
    await side.commit("中")
  }],
  ["everything selected", press("Cmd+a")],
  ["one end of it", press("ArrowRight")],
  ["letters at the end", type("end")],
]

const RICH: Step[] = [
  ["an empty paragraph", press("Enter", "Enter")],
  ["a list from its marker", type("- item")],
  ["bold", async (side) => {
    await side.press("Cmd+b")
    await side.type("bold")
    await side.press("Cmd+b")
    await side.type(" plain")
  }],
  ["HTML pasted", (side) =>
    side.paste("x y", "<html><head><title>t</title><style>p > a {}</style></head><body><p>x <strong>y</strong></p><script>1 < 2</script></body></html>")],
  ["code after an empty line", async (side) => {
    await click("await", 2)(side)
    await press("Cmd+ArrowRight", "Enter", "Enter")(side)
    await side.type("next")
  }],
]
const SOURCE: Step[] = [
  ["empty lines", async (side) => {
    await press("Enter", "Enter")(side)
    await side.type("  indented")
  }],
  ["up over an empty line", press("ArrowUp", "ArrowUp")],
]

async function walk(side: Side) {
  const seen: Record<string, unknown> = {}
  const run = async (editor: string, steps: Step[]) => {
    for (const [what, act] of steps) {
      await act(side).catch((error) => {
        seen[`${editor}: ${what} failed`] = String(error).slice(0, 200)
      })
      await sleep(120)
      seen[`${editor}: ${what}`] = await side.ev(STATE)
    }
    await side.press("Cmd+s")
    await sleep(500)
    seen[`${editor}: saved`] = await side.ev("richDoc.text()")
  }
  const other = `(() => {
    const button = [...document.querySelectorAll("[data-rich-tile] button")].find((el) => /^(Markdown|Formatted)$/.test(el.textContent))
    const r = button.getBoundingClientRect()
    return [r.left + r.width / 2, r.top + r.height / 2]
  })()`
  await until("the document", () => side.ev(`!!${EDITOR}`))
  await sleep(1000)
  const first = await side.ev("richDoc.text()")
  await run("document", [...SHARED, ...RICH])
  const flip = async () => {
    await side.click(...((await side.ev(other)) as [number, number]))
    await sleep(1000)
  }
  await flip()
  seen["opened as Markdown"] = await side.ev(`${EDITOR}.innerText ?? ""`).then(() => side.ev("richDoc.text()"))
  await side.ev(`richDoc.change(() => ${JSON.stringify(first)})`)
  await side.ev(`[...document.querySelectorAll("button")].find((el) => el.textContent === "Change it from outside").click()`)
  await sleep(600)
  await run("file", [...SHARED, ...SOURCE])
  await flip()
  seen["opened as a document again"] = await side.ev(`${EDITOR}.textContent`)
  seen["errors said"] = side.errors?.().slice(0, 5) ?? []
  return seen
}

export async function checkEditing(report: Report) {
  await build()
  const theirs = await browserSide().then((side) => walk(side).finally(() => side.close()))
  const ours = await ourSide().then((side) => walk(side).finally(() => side.close()))
  for (const [what, wanted] of Object.entries(theirs)) {
    const [a, b] = [JSON.stringify(wanted), JSON.stringify(ours[what])]
    let from = 0
    while (from < a.length && a[from] === b?.[from]) from++
    const part = (s = "") => s.slice(Math.max(0, from - 60), from + 160)
    if (what.endsWith(" failed")) {
      report.add(`editing: ${what}`, false, a)
      continue
    }
    report.add(`editing: ${what}`, a === b, a === b ? "" : `Chromium …${part(a)}\n    here     …${part(b)}`)
  }
  for (const what of Object.keys(ours)) if (!(what in theirs)) report.add(`editing: ${what}`, false, String(ours[what]))
}
