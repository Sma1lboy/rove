import { chromium } from "playwright-core"
import { atMost, launch, sleep, until } from "./app.ts"
import { type Backend, PLAIN_CHAT } from "./backend.ts"
import { row } from "./probe.ts"
import type { Report } from "./report.ts"

const BOX = `[...document.querySelectorAll("textarea")].find((el) => el.placeholder && el.getBoundingClientRect().width > 100)`
const MIDDLE = `(() => { const r = (${BOX})?.getBoundingClientRect(); return r ? [r.left + 60, r.top + r.height / 2] : null })()`
const VALUE = `(${BOX})?.value ?? null`
const LAST_REPLY = `(() => {
  const thread = document.querySelector('[data-tp-part="transcript-thread"]')
  const text = [...thread.querySelectorAll("p")].filter((el) => el.textContent.startsWith("This paragraph")).at(-1)
  const [r, item] = [text, [...thread.querySelectorAll("li")].at(-1)].map((el) => el.getBoundingClientRect())
  return [r.left, r.top, r.height, item.left, item.top]
})()`
const QUOTE = `(() => {
  const el = document.querySelector("[data-quote-selection]")
  const r = el?.getBoundingClientRect()
  return el?.dataset.open === "true" ? [r.left + r.width / 2, r.top + r.height / 2] : null
})()`
const FOCUSED = `(() => {
  const el = document.activeElement
  const name = el.getAttribute("aria-label") || el.placeholder || el.textContent || ""
  return el.localName + " " + name.trim().replace(/\\d+/g, "").slice(0, 20)
})()`
const GAPS = [0, 0, 20, 50, 100, 200]

interface Side {
  ev(script: string): Promise<any>
  click(x: number, y: number): Promise<unknown>
  drag(from: number[], to: number[]): Promise<unknown>
  type(text: string): Promise<unknown>
  press(key: string): Promise<unknown>
  compose(text: string): Promise<unknown>
  copy(text: string): Promise<unknown>
  copied?(): Promise<string>
  paste(text: string): Promise<unknown>
  held?(): Promise<unknown>
}

const pasteEvent = (text: string) => `(() => {
  const data = new DataTransfer()
  data.setData("text/plain", ${JSON.stringify(text)})
  const event = new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true })
  if (document.activeElement.dispatchEvent(event)) document.execCommand("insertText", false, ${JSON.stringify(text)})
})()`

async function browserSide(url: string): Promise<Side & { close(): Promise<void> }> {
  const browser = await chromium.launch({ channel: "chrome", headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await page.goto(url)
  const cdp = await page.context().newCDPSession(page)
  return {
    ev: (script) => page.evaluate(script),
    click: (x, y) => page.mouse.click(x, y),
    drag: async ([x, y], [u, v]) => {
      await page.mouse.move(x!, y!)
      await page.mouse.down()
      await page.mouse.move(u!, v!, { steps: 5 })
      await page.mouse.up()
    },
    type: (text) => page.keyboard.type(text),
    press: (key) => page.keyboard.press(key),
    compose: (text) =>
      cdp.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length }),
    copy: async () => {},
    paste: (text) => page.evaluate(pasteEvent(text)),
    close: async () => void (await atMost(5000, browser.close())),
  }
}

async function ourSide(url: string): Promise<Side & { close(): Promise<void> }> {
  const app = await launch({ ROVE_MYGO_URL: url })
  return {
    ...app,
    drag: async ([x, y], [u, v]) => {
      await app.input({ type: "pointerDown", x, y })
      for (let i = 1; i <= 5; i++)
        await app.input({ type: "pointerMove", x: x! + ((u! - x!) * i) / 5, y: y! + ((v! - y!) * i) / 5 })
      await app.input({ type: "pointerUp", x: u, y: v })
    },
    compose: (text) => app.input({ type: "compose", text }),
    copy: (text) => app.ev(`navigator.clipboard.writeText(${JSON.stringify(text)})`),
    copied: () => app.ev("navigator.clipboard.readText()"),
    paste: () => app.input({ type: "command", text: "paste" }),
    held: async () => {
      const { nodes } = await app.call("tree")
      const fields = nodes.filter((n: any) => n.selection).map((n: any) => [n.placeholder, n.value])
      return {
        page: await app.ev(VALUE),
        focus: await app.ev(FOCUSED),
        clipboard: await app.ev("navigator.clipboard.readText()"),
        fields,
      }
    },
  }
}

async function walk(side: Side, tag: string, backend: Backend) {
  const seen: Record<string, unknown> = {}
  let n = 0
  const id = () => `${tag}${n++}z`
  const old = (await until("the long chat's row", () => side.ev(row("Yuzu")))) as number[]
  const next = (await until("the plain chat's row", () => side.ev(row(PLAIN_CHAT)))) as number[]
  await side.click(next[0]!, next[1]!)
  await sleep(1500)
  const middle = (await until("the text box", () => side.ev(MIDDLE))) as [number, number]
  const box = () => side.click(...middle)
  const open = async (at: number[]) => {
    await side.click(at[0]!, at[1]!)
    await sleep(700)
  }
  const clear = async () => {
    await box()
    await side.ev(`(${BOX}).select()`)
    await side.press("Backspace")
    await sleep(150)
  }
  const arrived = (mark: string) =>
    until(mark, () => backend.sent(PLAIN_CHAT).some((text) => text.includes(mark)), 12_000).then(
      () => true,
      () => false,
    )
  const reads = async (what: string, wanted: string) => {
    const from = performance.now()
    const limit = 5000
    const read = async () => (await side.ev(VALUE)) === wanted
    const right = await atMost(limit, until(what, read, limit).catch(() => false))
    const ms = performance.now() - from
    const label = `${side.held ? "MyGo" : "Chromium"} ${what}`
    console.log(`        ${label}: ${Math.round(ms)} ms${ms > 1000 ? ", SLOW" : ""}`)
    if (!right || ms > limit) {
      const state = side.held ? await side.held() : await side.ev(VALUE)
      throw new Error(`${label} did not match within ${limit} ms: ${JSON.stringify(state)}`)
    }
    const value = await side.ev(VALUE)
    if (value !== wanted) throw new Error(`${label} changed to ${JSON.stringify(value)}`)
    return value
  }
  const strayed = (mark: string) => backend.sent("Yuzu").some((text) => text.includes(mark))
  const hide = (text: any) => (typeof text === "string" ? text.replaceAll(new RegExp(`${tag}\\d+z`, "g"), "#") : text)

  for (const [i, gap] of GAPS.entries()) {
    const mark = id()
    await open(old)
    const switched = side.click(next[0]!, next[1]!)
    if (gap) {
      await switched
      await sleep(gap)
    }
    const pressed = box()
    await switched
    await pressed
    await side.type(`${mark} 0s`)
    await side.press("Enter")
    await sleep(900)
    const left = await side.ev(VALUE)
    const sent = left ? false : await arrived(mark)
    if (left) await clear()
    await open(old)
    seen[`type and send ${gap} ms after a click on another chat (${i})`] = {
      sent,
      left: hide(left),
      oldBox: await side.ev(VALUE),
      strayed: strayed(mark),
    }
  }

  let mark = id()
  await open(old)
  await box()
  await side.type(mark)
  await side.compose("ni hao")
  await sleep(100)
  await open(next)
  const fresh = await side.ev(VALUE)
  await open(old)
  seen["another chat clicked while composing"] = {
    fresh,
    back: hide(await side.ev(VALUE)),
    strayed: strayed(mark),
  }
  await clear()

  mark = id()
  await open(next)
  await box()
  await side.type(mark)
  await side.compose("ni")
  await side.click(860, 300)
  await sleep(300)
  seen["transcript clicked while composing"] = hide(await side.ev(VALUE))
  await clear()

  mark = id()
  const two = `${mark} one\ntwo 0s`
  await open(next)
  await box()
  await side.copy(two)
  await sleep(150)
  await side.paste(two)
  seen["two lines pasted"] = hide(await reads("two lines pasted", two))
  await side.press("Enter")
  seen["paste sent"] = { sent: await arrived(mark), box: await side.ev(VALUE) }

  mark = id()
  await open(old)
  await side.copy(mark)
  await sleep(150)
  const switched = side.click(next[0]!, next[1]!)
  const pressed = box()
  await switched
  await pressed
  await side.paste(mark)
  const pasted = await reads("pasted right after a click on another chat", mark)
  await clear()
  await open(old)
  seen["pasted right after a click on another chat"] = {
    box: hide(pasted),
    oldBox: await side.ev(VALUE),
    strayed: strayed(mark),
  }

  mark = id()
  await open(next)
  await box()
  await side.type(mark)
  await side.press("Shift+Enter")
  await side.type("b 0s")
  const broken = await reads("Shift+Enter", `${mark}\nb 0s`)
  const early = backend.sent(PLAIN_CHAT).some((text) => text.includes(mark))
  await side.press("Enter")
  const sent = await arrived(mark)
  const afterEnter = await side.ev(VALUE)
  await open(old)
  seen["Shift+Enter, then Enter"] = {
    broken: hide(broken),
    early,
    sent,
    box: afterEnter,
    oldBox: await side.ev(VALUE),
    strayed: strayed(mark),
  }
  await box()
  await until(
    "the notices to go",
    async () => !(await side.ev(`!!document.querySelector("[data-pill-toast]")`)),
    15_000,
  )
  const stops: string[] = []
  for (let i = 0; i < 14; i++) {
    const step = async () => {
      await side.press(i < 10 ? "Tab" : "Shift+Tab")
      await sleep(40)
      return side.ev(FOCUSED)
    }
    const stop = await step()
    stops.push(stop.startsWith("body") ? await step() : stop)
  }
  seen["Tab and Shift+Tab"] = stops.join(", ")
  seen["the name shown for a focused button is gone once the focus moved on"] = await side.ev(
    `document.getElementById("rove-tip")?.getClientRects().length ?? 0`,
  )

  const [left, top, height, listLeft, listTop] = (await side.ev(LAST_REPLY)) as [number, number, number, number, number]
  const picked = "getSelection().toString()"
  await side.drag([left + 40, top + height / 2], [left + 560, top + height / 2])
  await sleep(300)
  seen["text selected with the mouse"] = await side.ev(picked)
  await side.drag([listLeft + 60, listTop + height / 2], [left + 100, top + height / 2])
  await sleep(300)
  seen["text selected upwards, over two paragraphs"] = await side.ev(picked)
  const wanted = await side.ev(picked)
  if (side.copied) await side.press("Cmd+C")
  await sleep(200)
  seen["the selection copied"] = side.copied ? await side.copied() : wanted
  await side.click(...((await until("the quote button", () => side.ev(QUOTE))) as [number, number]))
  await sleep(500)
  seen["the selection quoted"] = { box: await side.ev(VALUE), left: await side.ev(picked) }
  await clear()
  return seen
}

export async function checkInput(report: Report, backend: Backend) {
  const [theirs, ours] = await Promise.all([
    browserSide(backend.url).then((side) => walk(side, "c", backend).finally(() => side.close())),
    ourSide(backend.url).then((side) => walk(side, "m", backend).finally(() => side.close())),
  ])
  for (const [what, wanted] of Object.entries(theirs)) {
    const [a, b] = [JSON.stringify(wanted), JSON.stringify(ours[what])]
    const stray = /"strayed":true/.test(b ?? "")
    report.add(`input: ${what}`, a === b && !stray, a === b ? b : `Chromium ${a}, here ${b}`)
  }
}
