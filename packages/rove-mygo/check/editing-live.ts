import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { type App, launch, sleep, until } from "./app.ts"
import type { Backend } from "./backend.ts"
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
const reading = (text: string) => middle(`return !el.firstElementChild && el.textContent.trim() === ${JSON.stringify(text)}`)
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

export async function openFiles(app: App, session: string) {
  await press(app, session, row(session))
  await sleep(900)
  if (!(await app.ev(reading(DOC)))) await press(app, "the Files button", named("Files"))
}

async function typeInto(app: App) {
  await app.press("Cmd+Right")
  await app.type(" typed")
  await app.input({ type: "compose", text: "xian zuo" })
  await sleep(80)
  await app.press("Enter")
  await app.input({ type: "text", text: "先做" })
}

export async function checkEditingLive(report: Report, backend: Backend) {
  const { taskId, cwd } = backend.taskOf(SESSION)
  const { dir } = backend.api(["doc-list", "--task-id", taskId])
  mkdirSync(dir, { recursive: true })
  writeFileSync(`${dir}/${DOC}`, "# Plan\n\nShip the limiter first.\n")
  writeFileSync(`${cwd}/${FILE}`, "export const limit = 1\nexport const name = 'a'\n")
  const doc = "# Plan\n\nShip the limiter first. typed先做\n"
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
