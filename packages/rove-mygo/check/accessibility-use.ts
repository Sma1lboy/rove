import { type SystemNode, act, everyNode, nameOf, systemTree } from "./accessibility-tree.ts"
import { type App, launch, sleep, until } from "./app.ts"
import { type Backend, PLAIN_CHAT } from "./backend.ts"
import { openOurs } from "./pages.ts"
import { row } from "./probe.ts"
import type { Report } from "./report.ts"

const COUNT = `(() => {
  const host = globalThis.__host
  globalThis.__told = { trees: 0, spoken: [] }
  globalThis.__host = (op, arg) => {
    if (op === "access") {
      __told.trees++
      const end = arg.indexOf('{"focus"')
      for (const x of JSON.parse(arg.slice(0, end))) __told.spoken.push([Math.round(performance.now()), x.text])
    }
    return host(op, arg)
  }
  return true
})()`
const OPENING = "I traced the refund path end to end"
const THREAD = `document.querySelector('[data-tp-part="transcript-thread"]')`
const PROMPT = "Describe a task or ask a question"

async function seek(
  app: App,
  role: string,
  what: string | ((node: SystemNode) => boolean),
): Promise<SystemNode | undefined> {
  const fits = typeof what === "string" ? (node: SystemNode) => nameOf(node) === what : what
  for (const node of everyNode(await systemTree(app))) if (node.Role === role && fits(node)) return node
}

async function reached(report: Report, what: string, read: () => Promise<unknown>) {
  const from = performance.now()
  const fine = await until(what, read, 5000).then(
    () => true,
    () => false,
  )
  report.add(`accessibility: ${what}`, fine, fine ? `${Math.round(performance.now() - from)} ms` : "")
}

export async function checkUse(report: Report) {
  const { app } = await openOurs("home", null)
  try {
    await app.ev(COUNT)
    const box = `document.querySelector("textarea[placeholder]")`
    await app.ev(`${box}.focus()`)
    await app.type("quiet")
    await sleep(500)
    const early = await app.ev("__told.trees")
    report.add("accessibility: nothing is made before anyone asks", early === 0, `${early} trees`)

    await reached(report, "the first question gets a tree", async () => seek(app, "AXTextArea", PROMPT))
    await reached(
      report,
      "the text box holds what was typed",
      async () => (await seek(app, "AXTextArea", PROMPT))?.Value === "quiet",
    )
    await act(app, "value", "AXTextArea", PROMPT, "写一个 parser")
    await reached(report, "setting a value reaches the page", () => app.ev(`${box}.value === "写一个 parser"`))
    await act(app, "insert", "AXTextArea", PROMPT, " 🎉 done")
    await reached(report, "typing at the caret reaches the page", () =>
      app.ev(`${box}.value === "写一个 parser 🎉 done"`),
    )
    await reached(
      report,
      "the button is available now",
      async () => (await seek(app, "AXButton", "Start session"))?.Enabled,
    )
    await act(app, "focus", "AXButton", "Settings")
    await reached(report, "the focus moves", async () => (await seek(app, "AXButton", "Settings"))?.Focused)

    await act(app, "AXPress", "AXButton", "Mods")
    await reached(report, "a press opens a page", () => seek(app, "AXHeading", "Mods"))
    await scrolls(app, report)
    await rests(app, report)
  } finally {
    await app.close()
  }
}

async function scrolls(app: App, report: Report) {
  await act(app, "AXPress", "AXButton", "Settings")
  const name = "Terminal scrollback rows (100–100000)"
  const inside = async () => {
    const [field, main] = [await seek(app, "AXIncrementor", name), await seek(app, "AXGroup", "Settings")]
    return (
      !!field &&
      !!main &&
      field.frame[1]! >= main.frame[1]! &&
      field.frame[1]! + field.frame[3]! <= main.frame[1]! + main.frame[3]!
    )
  }
  const chosen = async () => (await seek(app, "AXRadioButton", "xterm.js"))?.Value
  await until("the settings", () => seek(app, "AXIncrementor", name), 8000).catch(() => {})
  await act(app, "AXPress", "AXRadioButton", "xterm.js")
  await reached(report, "a choice is made", async () => (await chosen()) === 1)
  await act(app, "AXScrollToVisible", "AXIncrementor", name)
  await reached(report, "a control scrolls into view", inside)
  const rows = async () => Number((await seek(app, "AXIncrementor", name))?.Value)
  const from = await rows()
  await act(app, "AXIncrement", "AXIncrementor", name)
  await sleep(500)
  report.add("accessibility: a number steps", (await rows()) > from, `${from} to ${await rows()}`)
}

async function rests(app: App, report: Report) {
  await act(app, "patience", "", "", "1s")
  await sleep(1500)
  await app.ev(`document.title = document.body.setAttribute("data-x", 1)`)
  await sleep(600)
  const from = await app.ev("__told.trees")
  for (let i = 0; i < 5; i++) {
    await app.ev(`document.body.setAttribute("data-x", ${i + 2})`)
    await sleep(200)
  }
  const after = await app.ev("__told.trees")
  report.add("accessibility: it stops when nobody asks any more", after === from, `${after - from} trees`)
  await systemTree(app)
  await app.ev(`document.querySelector("nav h2 button").setAttribute("aria-label", "Renamed")`)
  await reached(report, "it starts again when asked", () => seek(app, "AXButton", "Renamed"))
}

export async function checkSpeech(report: Report, backend: Backend) {
  const app = await launch({ ROVE_MYGO_URL: backend.url })
  try {
    const at = (await until("the chat's row", () => app.ev(row(PLAIN_CHAT)))) as [number, number]
    await app.click(...at)
    let length = -1
    await until("the bot's greeting to end", async () => {
      const was = length
      length = await app.ev(`${THREAD}?.textContent.length ?? 0`)
      if (length > 100 && length === was) return true
      await sleep(1500)
    })
    await app.click(...((await until("another chat's row", () => app.ev(row("Yuzu")))) as [number, number]))
    await sleep(1000)
    await app.ev(COUNT)
    await systemTree(app)
    await app.click(...at)
    await until("the text box", () => seek(app, "AXTextArea", (node) => !!node.Focused), 10_000)
    await sleep(1500)
    const early = await app.ev("__told.spoken")
    report.add(
      "accessibility: opening a chat reads nothing out",
      !early.length,
      early.length ? JSON.stringify(early) : "",
    )
    const count = `${THREAD}.textContent.split(${JSON.stringify(OPENING)}).length - 1`
    const before = await app.ev(count)
    await app.type("stream 5s please")
    await app.press("Enter")
    await sleep(10_000)
    const spoken: [number, string][] = await app.ev("__told.spoken")
    const said = spoken.map(([, text]) => text).join("\n")
    const pause = Math.min(...spoken.slice(1).map(([time], i) => time - spoken[i]![0]))
    const [heard, shown] = [said.split(OPENING).length - 1, (await app.ev(count)) - before]
    const fine =
      spoken.length > 1 &&
      spoken.length < 10 &&
      pause >= 1400 &&
      shown > 0 &&
      heard === shown &&
      !said.includes("please")
    report.add(
      "accessibility: a streamed reply is read by sentences, once, without your own words",
      fine,
      `${spoken.length} times, shortest pause ${pause} ms, ${said.length} characters, opening read ${heard} of ${shown}`,
    )
    if (process.env.ROVE_MYGO_SHOW || !fine) console.log(spoken)
  } finally {
    await app.close()
  }
}
