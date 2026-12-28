import { randomUUID } from "node:crypto"
import { appendFileSync, existsSync, readFileSync, rmSync } from "node:fs"
import { loadavg } from "node:os"
import { Glob } from "bun"
import { act, systemTree } from "./accessibility-tree.ts"
import { type App, launch, sleep, until } from "./app.ts"
import { type Backend, PLAIN_CHAT, startBackend } from "./backend.ts"
import { row } from "./probe.ts"

type Span = { name: string; from: number; to: number; note: string }
const MESSAGES = 1500
const LETTERS = "the quick brown fox jumps over the lazy dog and runs away again"
const THREAD = `document.querySelector('[data-tp-part="transcript-thread"]')`
const ENTRIES = `document.querySelectorAll("[data-index]").length`
const BOX = `(() => {
  const el = [...document.querySelectorAll("textarea")].find((el) => el.placeholder && el.getBoundingClientRect().width > 100)
  const r = el?.getBoundingClientRect()
  return r ? [r.left + 60, r.top + r.height / 2] : null
})()`

async function spans(app: App): Promise<Span[]> {
  const file = `${app.root}/latency`
  rmSync(file, { force: true })
  await app.ev("__latDump()")
  await until("the spans", () => existsSync(file))
  return readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .map((line) => line.split("\t"))
    .map(([name, from, to, note]) => ({ name: name!, from: Number(from), to: Number(to), note: note ?? "" }))
}

function fillChat(backend: Backend) {
  const pattern = `**/projects/*-${PLAIN_CHAT.toLowerCase()}/*.jsonl`
  const [file] = [...new Glob(pattern).scanSync({ cwd: backend.root, dot: true, absolute: true })]
  if (!file) throw new Error("the bot has no transcript")
  const last = JSON.parse(readFileSync(file, "utf8").trim().split("\n").at(-1)!)
  const line = (i: number) => {
    const user = i % 2 === 0
    const text = user
      ? `[M${i}] Question ${i}: how should part ${i} work?`
      : `[M${i}] Reply ${i}\n\nSome text with **bold**, \`code\` and 中文.\n\n- one\n- two\n\n\`\`\`ts\nexport const item = ${i}\n\`\`\``
    const message = user
      ? { role: "user", content: text }
      : { ...last.message, id: `msg_${i}`, role: "assistant", content: [{ type: "text", text }] }
    return `${JSON.stringify({ ...last, type: user ? "user" : "assistant", uuid: randomUUID(), timestamp: new Date().toISOString(), message })}\n`
  }
  appendFileSync(file, Array.from({ length: MESSAGES }, (_, i) => line(i)).join(""))
}

const list = (all: number[]) => {
  const sorted = [...all].sort((a, b) => a - b)
  const at = (share: number) =>
    sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))]?.toFixed(1) ?? "-"
  return `${sorted.length} | ${at(0.5)} | ${at(0.95)} | ${sorted.at(-1)?.toFixed(1) ?? "-"}`
}

function report(what: string, all: Span[], frames: number[]) {
  console.log(`| ${what} | ${list(frames)} |`)
  for (const name of [...new Set(all.map((s) => s.name))].filter((name) => name.startsWith("access")))
    console.log(
      `| ${what}: ${name} | ${list(all.filter((s) => s.name === name).map((s) => s.to - s.from))} | ${all.findLast((s) => s.name === name)!.note}`,
    )
}

const frameAfter = (all: Span[], at: number) => all.find((s) => s.name === "after" && s.from >= at)

async function typing(app: App, what: string) {
  await app.click(...((await until("the text box", () => app.ev(BOX))) as [number, number]))
  await sleep(500)
  await spans(app)
  for (const letter of LETTERS) {
    await app.type(letter)
    await sleep(90 + Math.random() * 60)
  }
  const all = await spans(app)
  const frames = all
    .filter((s) => s.name === "input" && s.note === "text")
    .flatMap((key) => {
      const task = all.find((s) => s.name === "task" && s.from >= key.from && /"t":"input"|"c":false/.test(s.note))
      const applied = task && all.find((s) => s.name === "apply" && s.to >= task.from && s.from <= task.to + 4)
      const frame = applied && frameAfter(all, applied.to)
      return frame ? [frame.from - key.from] : []
    })
  report(what, all, frames)
  await app.ev(`(() => { const el = document.activeElement; el.select?.() })()`)
  await app.press("Backspace")
}

async function streaming(app: App, what: string) {
  await app.click(...((await until("the text box", () => app.ev(BOX))) as [number, number]))
  await app.type("stream 6s")
  await app.press("Enter")
  await sleep(1500)
  await spans(app)
  await sleep(4000)
  const all = await spans(app)
  const frames = all
    .filter((s) => s.name === "received" && !s.note.startsWith('{"id"'))
    .flatMap((message) => {
      const applied = all.find((s) => s.name === "apply" && s.from >= message.from)
      const frame = applied && applied.from - message.from < 100 && frameAfter(all, applied.to)
      return frame ? [frame.from - message.from] : []
    })
  report(what, all, frames)
  await sleep(3000)
}

const backend = await startBackend({ messages: 2 })
let app: App | undefined
try {
  await sleep(7000)
  fillChat(backend)
  app = await launch({ ROVE_MYGO_URL: backend.url, ROVE_MYGO_LATENCY: "latency" })
  await app.click(...((await until("the chat's row", () => app!.ev(row(PLAIN_CHAT)))) as [number, number]))
  await until("the messages", () => app!.ev(`${ENTRIES} > 20`), 15_000)
  await sleep(1500)
  for (let i = 0; i < Number(process.argv[2] ?? 0); i++) {
    await app.ev(`${THREAD}.scrollTop = 30`)
    await sleep(900)
  }
  await app.ev(`${THREAD}.scrollTop = 1e9`)
  console.log(
    `load ${loadavg()[0]!.toFixed(1)}; ${await app.ev(ENTRIES)} messages on the page, ${MESSAGES} in the chat`,
  )
  console.log("| ms | count | p50 | p95 | max |\n|---|---|---|---|---|")
  await typing(app, "letter, off")
  await streaming(app, "stream, off")
  await act(app, "patience", "", "", "1h")
  await spans(app)
  await systemTree(app)
  await sleep(1500)
  report("first tree", await spans(app), [])
  await typing(app, "letter, on")
  await streaming(app, "stream, on")
} finally {
  await app?.close()
  await backend.stop()
}
process.exit()
