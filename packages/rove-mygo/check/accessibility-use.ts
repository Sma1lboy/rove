import { type SystemNode, act, everyNode, held, nameOf, outline, systemTree } from "./accessibility-tree.ts"
import { type App, launch, sleep, until } from "./app.ts"
import { type Backend, PLAIN_CHAT } from "./backend.ts"
import { openOurs } from "./pages.ts"
import { row } from "./probe.ts"
import type { Report } from "./report.ts"

const COUNT = `(() => {
  const host = globalThis.__host
  globalThis.__told = { trees: 0, spoken: [], all: "" }
  globalThis.__host = (op, arg) => {
    if (op === "access") {
      __told.trees++
      __told.all += arg
      for (const x of JSON.parse(arg).spoken ?? []) __told.spoken.push([Math.round(performance.now()), x.text])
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

    const inner = (await outline(app)).filter(([, , asked]) => asked).map(([of, name]) => `${of} ${name}`)
    await sleep(300)
    const after = await app.ev("__told.trees")
    report.add(
      "accessibility: asking for the window's title, frame or children makes nothing",
      !inner.length && !after,
      inner.join(", "),
    )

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
    await hides(app, report)
    await matches(app, report, "after all that")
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

const SECRET = "hunter2-not-for-reading"

async function hides(app: App, report: Report) {
  await app.ev(`(() => {
    const box = document.createElement("div")
    box.setAttribute("tabindex", "0")
    box.innerHTML = '<label for="pw">Token</label><input id="pw" type="password" value="${SECRET}"><p>beside it</p>'
    document.body.append(box)
    globalThis.__secret = box
    return box.querySelector("input").value
  })()`)
  await until("the password box", () => seek(app, "AXTextField", "Token"), 5000).catch(() => {})
  const box = await seek(app, "AXTextField", "Token")
  await act(app, "value", "AXTextField", "Token", `${SECRET}-2`)
  const set = await until(
    "the new password",
    () => app.ev(`__secret.querySelector("input").value === "${SECRET}-2"`),
    3000,
  ).catch(() => false)
  await app.ev(`__secret.querySelector("p").textContent = "still beside it"`)
  await sleep(500)
  const [system, sent] = [JSON.stringify(await systemTree(app)), await app.ev("__told.all")]
  const seen = sent.includes("still beside it") && system.includes("still beside it")
  const leaks = [system, sent].filter((text) => text.includes(SECRET)).length
  report.add(
    "accessibility: a password can be set and is never told",
    !!set && seen && !leaks && box?.Subrole === "AXSecureTextField",
    `set ${!!set}, ${leaks} leaks, ${box?.Subrole}`,
  )
  await app.ev("__secret.remove(), 1")
}

async function matches(app: App, report: Report, when: string) {
  const drift: string[][] = await app.ev("__accessDrift()")
  report.add(
    `accessibility: the tree kept up to date is the one made anew, ${when}`,
    !drift.length,
    drift.length ? JSON.stringify(drift.slice(0, 4)).slice(0, 900) : "",
  )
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
  const left = await held(app)
  report.add("accessibility: and gives its memory back", left === 0, `${left} elements held`)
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
    await matches(app, report, "after a streamed reply")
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
