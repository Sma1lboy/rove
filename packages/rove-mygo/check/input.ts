import { chromium } from "playwright-core"
import { atMost, launch, sleep, until } from "./app.ts"
import { type Backend, PLAIN_CHAT } from "./backend.ts"
import { row } from "./probe.ts"
import type { Report } from "./report.ts"

const BOX = `[...document.querySelectorAll("textarea")].find((el) => el.placeholder && el.getBoundingClientRect().width > 100)`
const MIDDLE = `(() => { const r = (${BOX})?.getBoundingClientRect(); return r ? [r.left + 60, r.top + r.height / 2] : null })()`
const VALUE = `(${BOX})?.value ?? null`
const GAPS = [0, 0, 20, 50, 100, 200]

interface Side {
  ev(script: string): Promise<any>
  click(x: number, y: number): Promise<unknown>
  type(text: string): Promise<unknown>
  press(key: string): Promise<unknown>
  compose(text: string): Promise<unknown>
  copy(text: string): Promise<unknown>
  paste(text: string): Promise<unknown>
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
    compose: (text) => app.input({ type: "compose", text }),
    copy: (text) => app.ev(`navigator.clipboard.writeText(${JSON.stringify(text)})`),
    paste: () => app.input({ type: "command", text: "paste" }),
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
  await sleep(300)
  seen["two lines pasted"] = hide(await side.ev(VALUE))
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
  await sleep(900)
  const pasted = await side.ev(VALUE)
  if (pasted) await clear()
  await open(old)
  seen["pasted right after a click on another chat"] = { box: hide(pasted), oldBox: await side.ev(VALUE) }

  mark = id()
  await open(next)
  await box()
  await side.type(mark)
  await side.press("Shift+Enter")
  await side.type("b 0s")
  await sleep(300)
  const broken = await side.ev(VALUE)
  const early = backend.sent(PLAIN_CHAT).some((text) => text.includes(mark))
  await side.press("Enter")
  seen["Shift+Enter, then Enter"] = {
    broken: hide(broken),
    early,
    sent: await arrived(mark),
    box: await side.ev(VALUE),
  }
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
