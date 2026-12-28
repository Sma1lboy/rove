import { existsSync, readFileSync, rmSync } from "node:fs"
import { loadavg } from "node:os"
import { type App, launch, sleep, until } from "./app.ts"
import { startBackend } from "./backend.ts"
import { row } from "./probe.ts"

type Span = { name: string; from: number; to: number; note: string }
const ROUNDS = Number(process.argv[2] ?? 15)
const THREAD = `document.querySelector('[data-tp-part="transcript-thread"]')`
const ENTRIES = `document.querySelectorAll("[data-index]").length`
const BOX = `(() => {
  const el = [...document.querySelectorAll("textarea")].find((el) => el.placeholder && el.getBoundingClientRect().width > 100)
  const r = el?.getBoundingClientRect()
  return r ? [r.left + 60, r.top + r.height / 2] : null
})()`
const shows = (text: string) =>
  `[...document.querySelectorAll("[data-index]")].some((el) => el.textContent.includes(${JSON.stringify(text)}))`
const results = new Map<string, number[]>()
const add = (what: string, ms: number) => results.set(what, [...(results.get(what) ?? []), ms])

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

const goal = (app: App, name: string, reached: string) =>
  app.ev(`(globalThis.__goal = { name: ${JSON.stringify(name)}, ok: () => ${reached} }, 1)`)
const frameAfter = (all: Span[], at: number) => all.find((s) => s.name === "after" && s.from >= at)

async function open(app: App, what: string, at: number[], reached: string, count: boolean) {
  await spans(app)
  await goal(app, what, reached)
  await app.click(at[0]!, at[1]!)
  await sleep(900)
  const all = await spans(app)
  const end = all.find((s) => s.name === "goal")
  const from = all.find((s) => s.name === "input")
  const frame = end && frameAfter(all, end.to)
  if (!from || !frame) throw new Error(`${what}: no frame shows it`)
  if (count) add(what, frame.from - from.from)
}

async function openChats(app: App) {
  const long = (await until("the long chat", () => app.ev(row("Yuzu")))) as number[]
  const short = (await until("the short chat", () => app.ev(row("Alfred")))) as number[]
  for (let i = -3; i < ROUNDS; i++) {
    await open(app, "open a long chat", long, shows("[M"), i >= 0)
    await open(app, "open a short chat", short, shows("Tool steps done."), i >= 0)
  }
}

async function type(app: App) {
  await app.click(...((await until("the text box", () => app.ev(BOX))) as [number, number]))
  await sleep(300)
  await spans(app)
  for (const letter of "the quick brown fox jumps over the lazy dog") {
    await app.type(letter)
    await sleep(110)
  }
  const all = await spans(app)
  for (const key of all.filter((s) => s.name === "input" && s.note === "text")) {
    const task = all.find((s) => s.name === "task" && s.from >= key.from && /"t":"input"|"c":false/.test(s.note))
    const applied = task && all.find((s) => s.name === "apply" && s.to >= task.from && s.from <= task.to + 4)
    const frame = applied && frameAfter(all, applied.to)
    if (frame) add("letter typed, page redrawn", frame.from - key.from)
  }
}

async function loadOlder(app: App) {
  await app.click(...((await app.ev(row("Yuzu"))) as [number, number]))
  await sleep(1500)
  for (let i = 0; i < 5; i++) {
    const before = await app.ev(ENTRIES)
    await spans(app)
    await goal(app, "older", `${ENTRIES} > ${before}`)
    await app.ev(`${THREAD}.scrollTop = 30`)
    await sleep(1100)
    const all = await spans(app)
    const end = all.find((s) => s.name === "goal")
    const reply = end && all.findLast((s) => s.name === "received" && s.note.startsWith('{"id"') && s.from < end.from)
    const frame = end && frameAfter(all, end.to)
    if (!reply || !frame) throw new Error("older messages did not load")
    add("older messages arrived, drawn", frame.from - reply.from)
  }
}

const backend = await startBackend({ messages: 1500 })
const app = await launch({ ROVE_MYGO_URL: backend.url, ROVE_MYGO_LATENCY: "latency" })
try {
  await sleep(3000)
  await openChats(app)
  await type(app)
  await loadOlder(app)
  const at = (list: number[], share: number) =>
    [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * share))]!.toFixed(1)
  console.log(`load ${loadavg()[0]!.toFixed(1)}; milliseconds from the input reaching the app to its frame handed over`)
  console.log("| | count | p50 | p95 | max |\n|---|---|---|---|---|")
  for (const [what, list] of results)
    console.log(`| ${what} | ${list.length} | ${at(list, 0.5)} | ${at(list, 0.95)} | ${Math.max(...list).toFixed(1)} |`)
} finally {
  await app.close()
  await backend.stop()
}
process.exit()
