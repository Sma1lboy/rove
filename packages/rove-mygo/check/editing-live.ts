import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { type App, launch, sleep, until } from "./app.ts"
import { type Backend, PLAIN_CHAT } from "./backend.ts"
import { row } from "./probe.ts"
import type { Report } from "./report.ts"

const SESSION = "Page the audit log"
const OTHER = "Tidy the README"
const DOC = "plan.md"
const FILE = "notes.ts"
const SHOTS = process.env.ROVE_MYGO_SHOTS

const middle = (find: string) => `(() => {
  const el = [...document.querySelectorAll("*")].findLast((el) => { ${find} })
  const r = el?.getBoundingClientRect()
  return r && r.width > 2 && r.height > 2 && r.top >= 0 ? [r.left + Math.min(r.width / 2, 40), r.top + r.height / 2] : null
})()`
const named = (name: string) => middle(`return el.localName === "button" && el.getAttribute("aria-label") === ${JSON.stringify(name)}`)
export const reading = (text: string) => middle(`return !el.firstElementChild && el.textContent.trim() === ${JSON.stringify(text)}`)
const line = (editor: string, text: string) =>
  middle(`return el.matches("${editor}") && el.textContent.includes(${JSON.stringify(text)})`)

export const press = async (app: App, what: string, script: string) => {
  await app.click(...((await until(what, () => app.ev(script), 10_000)) as [number, number]))
  await sleep(400)
}
const shot = (app: App, name: string) => (SHOTS ? app.shot(`${SHOTS}/${name}.png`) : undefined)
const settles = (path: string, wanted: (text: string) => boolean) =>
  until(path, () => wanted(readFileSync(path, "utf8")), 10_000).then(
    () => true,
    () => false,
  )

export const FILES = {
  close: (name: string) => `(() => {
    const tab = [...document.querySelectorAll("button")].findLast((el) => el.getAttribute("aria-label")?.startsWith("Close") && el.parentElement.textContent.includes(${JSON.stringify(name)}))
    const r = tab?.getBoundingClientRect()
    return r && r.width > 2 ? [r.left + r.width / 2, r.top + r.height / 2] : null
  })()`,
}

export async function reopened(app: App, name: string) {
  await press(app, name, reading(name))
  await sleep(1500)
  if (await app.ev(reading("Edit"))) await press(app, "Edit", reading("Edit"))
  await sleep(4000)
}

export async function openFiles(app: App, session: string, name = DOC) {
  await press(app, session, row(session))
  await sleep(900)
  if (!(await app.ev(reading(name)))) await press(app, "the Files button", named("Files"))
}

async function typeInto(app: App) {
  await app.press("Cmd+Right")
  await app.type(" typed")
  await app.input({ type: "compose", text: "xian zuo" })
  await sleep(80)
  await app.press("Enter")
  await app.input({ type: "text", text: "先做" })
}

const BOX = `[...document.querySelectorAll("textarea")].find((el) => el.placeholder && el.getBoundingClientRect().width > 100)`

async function enterWhileComposing(app: App, report: Report, backend: Backend) {
  const [sentMark, keptMark] = ["composed1z", "composed2z"]
  const sent = (mark: string) => backend.sent(PLAIN_CHAT).filter((text) => text.includes(mark))
  await press(app, "the plain chat", row(PLAIN_CHAT))
  await sleep(1200)
  await press(app, "the text box", `(() => { const r = (${BOX})?.getBoundingClientRect(); return r ? [r.left + 60, r.top + r.height / 2] : null })()`)
  await app.type(sentMark)
  await app.input({ type: "compose", text: "ni hao" })
  await sleep(80)
  await app.input({ type: "text", text: "你好" })
  await sleep(1000)
  const early = sent(sentMark)
  await app.press("Enter")
  await until("the message", () => sent(sentMark).length > 0, 10_000).catch(() => false)
  const said = JSON.stringify([early, sent(sentMark)])
  report.add("documents: composed text is sent once, by the Enter after it", said === JSON.stringify([[], [`${sentMark}你好`]]), said)
  await app.type(keptMark)
  await app.input({ type: "compose", text: "ni hao" })
  await sleep(80)
  await app.press("Enter")
  await sleep(1500)
  report.add("documents: Enter while composing sends nothing in a chat", !sent(keptMark).length, JSON.stringify(sent(keptMark)))
}

export async function checkEditingLive(report: Report, backend: Backend) {
  const { taskId, cwd } = backend.taskOf(SESSION)
  const { dir } = backend.api(["doc-list", "--task-id", taskId])
  mkdirSync(dir, { recursive: true })
  writeFileSync(`${dir}/${DOC}`, "# Plan\n\nShip the **limiter** first.\n")
  writeFileSync(`${cwd}/${FILE}`, "export const limit = 1\nexport const name = 'a'\n")
  const typed = "Ship the **limiter** first. typed先做\n"
  const doc = `# Plan\n\n${typed}`
  const file = "export const limit = 1 typed先做\nexport const name = 'a'\n"
  let app = await launch({ ROVE_MYGO_URL: backend.url })
  try {
    await openFiles(app, SESSION)
    await press(app, "the document", reading(DOC))
    await press(app, "the Edit button", reading("Edit"))
    await press(app, "its text", line(".ProseMirror p", "Ship the limiter"))
    await typeInto(app)
    await shot(app, "document")
    report.add("documents: a document saves what was typed", await settles(`${dir}/${DOC}`, (text) => text === doc), JSON.stringify(readFileSync(`${dir}/${DOC}`, "utf8")))
    await app.press("Cmd+Shift+Left")
    await app.input({ type: "command", text: "copy" })
    await sleep(300)
    await app.press("Right")
    await app.press("Enter")
    await app.input({ type: "command", text: "paste" })
    const twice = await settles(`${dir}/${DOC}`, (text) => text === `${doc}\n${typed}`)
    report.add("documents: bold text copied and pasted stays bold", twice, JSON.stringify(readFileSync(`${dir}/${DOC}`, "utf8")))
    await press(app, "another session", row(OTHER))
    await sleep(800)
    await press(app, "the session again", row(SESSION))
    await sleep(800)
    const kept = `document.querySelector(".ProseMirror")?.textContent ?? ""`
    report.add("documents: the document is as it was after another session", (await app.ev(kept)).includes("first. typed先做"), await app.ev(kept))
    await openFiles(app, SESSION)
    await press(app, "the file", reading(FILE))
    await press(app, "its Edit button", reading("Edit"))
    await press(app, "its text", line(".cm-line", "limit = 1"))
    await typeInto(app)
    await shot(app, "file")
    await app.press("Cmd+S")
    report.add("documents: a file saves what was typed", await settles(`${cwd}/${FILE}`, (text) => text === file), JSON.stringify(readFileSync(`${cwd}/${FILE}`, "utf8")))
    await enterWhileComposing(app, report, backend)
    const errors = app.log().split("\n").filter((said) => /script error|\] error/.test(said))
    report.add("documents: no script errors", !errors.length, errors.slice(0, 3).join("\n    "))
    await app.close()
    app = await launch({ ROVE_MYGO_URL: backend.url })
    await openFiles(app, SESSION)
    await press(app, "the document", reading(DOC))
    const read = `document.querySelector("[data-doc-text]")?.textContent ?? ""`
    const again = await until("the text", () => app.ev(read), 8000).catch(() => "")
    report.add("documents: the document is still there after a restart", again.includes("first. typed先做"), again)
    await shot(app, "restarted")
  } finally {
    await shot(app, "last")
    await app.close()
  }
}
