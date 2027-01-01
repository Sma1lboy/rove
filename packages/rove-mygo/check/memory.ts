import { mkdirSync, writeFileSync } from "node:fs"
import { parseArgs } from "node:util"
import { type App, launch, sleep, until } from "./app.ts"
import { row } from "./probe.ts"

// How much memory the app holds over time, and in which layer.
//   bun check/memory.ts demo             demo data, nobody touches the window
//   bun check/memory.ts live             a real server, three sessions at work, another chat in view
//   bun check/memory.ts switch           200 changes between two chats, then two minutes of rest, twice
// It needs the test app: bun run build.
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    minutes: { type: "string", default: "20" },
    motion: { type: "string", default: "less" },
    out: { type: "string", default: "/private/tmp/rove-mygo-memory" },
  },
})
const mode = positionals[0] ?? "demo"
if (!["demo", "live", "switch"].includes(mode)) throw new Error(`no measurement called ${mode}`)
const MINUTES = Number(values.minutes)
const OUT = `${values.out}/${mode}-${values.motion}-${new Date().toISOString().slice(11, 19).replaceAll(":", "")}`
const MB = 1024 * 1024
const WORKERS = ["Mikan", "Kabosu", "Ponkan"]
const SWITCHES = 200

type Numbers = Record<string, number>
interface Sample {
  minute: number
  what: string
  total: number
  system: Numbers
  page: Numbers & { types?: Numbers }
  go: Numbers & { tables: Numbers }
}

const run = (...command: string[]) => {
  const { stdout, stderr, exitCode } = Bun.spawnSync(command, { timeout: 60_000 })
  if (exitCode !== 0) throw new Error(`${command.join(" ")}: ${stderr.toString().slice(0, 500)}`)
  return stdout.toString()
}

// Dirty bytes by the kind of memory, compressed ones among them, which is what
// the system charges the process. The columns are found by their titles.
function system(pid: number) {
  const said = run("footprint", "-f", "bytes", "-p", String(pid))
  const lines = said.split("\n")
  const total = Number(/Footprint: (\d+) B/.exec(said)?.[1])
  const head = lines.find((line) => /Dirty/.test(line) && /Category/.test(line))
  if (!head || !total) throw new Error(`footprint said something else:\n${said.slice(0, 1500)}`)
  const titles = head.trim().split(/\s{2,}/)
  const kinds: Numbers = {}
  for (const line of lines.slice(lines.indexOf(head) + 1)) {
    const cells = line.trim().split(/\s{2,}/)
    const name = cells[titles.indexOf("Category")]
    if (!name || !/\d/.test(line) || /TOTAL/.test(name)) continue
    const dirty = Number.parseInt(cells[titles.indexOf("Dirty")] ?? "", 10)
    if (dirty) kinds[name] = (kinds[name] ?? 0) + dirty / MB
  }
  const sum = Object.values(kinds).reduce((a, b) => a + b, 0)
  if (Math.abs(sum * MB - total) > total * 0.1)
    throw new Error(`the kinds add up to ${sum.toFixed(0)} MB, not ${(total / MB).toFixed(0)}:\n${said.slice(0, 3000)}`)
  return { total: total / MB, kinds }
}

async function sample(app: App, minute: number, what = ""): Promise<Sample> {
  const { total, kinds } = system(app.pid)
  const from = app.log().length
  await app.ev(`(delete globalThis.__memory, __host("memory", ""))`)
  const { tables, ...numbers } = await until("the app's own numbers", () => app.ev("globalThis.__memory ?? null"))
  const line = await until("JavaScriptCore's numbers", () => /\[js\] (\{.*"heapSize".*\})/.exec(app.log().slice(from))?.[1])
  const { objectTypeCounts, protectedObjectTypeCounts: _, ...page } = JSON.parse(line)
  const go = Object.fromEntries(Object.entries(numbers).map(([k, v]) => [k, /^go(Inuse|Live|Idle|Sys)$/.test(k) ? (v as number) / MB : v]))
  page.elements = await app.ev(`document.querySelectorAll("*").length`)
  for (const k of ["heapSize", "heapCapacity", "extraMemorySize"]) if (k in page) page[k] /= MB
  return { minute, what, total, system: kinds, page: { ...page, types: objectTypeCounts }, go: { ...go, tables } as Sample["go"] }
}

// Memory that is only waiting to be collected goes with a trim. What is left
// is held, and the two listings say by what.
async function held(app: App, minute: number, what: string) {
  await app.ev(`__host("memory-trim", "")`)
  await sleep(3000)
  const now = await sample(app, minute, what)
  const name = `${OUT}/${what.replaceAll(" ", "-")}`
  await app.ev(`__host("memory-profile", ${JSON.stringify(`${name}.go.pprof`)})`)
  writeFileSync(`${name}.malloc.txt`, run("heap", "-s", String(app.pid)))
  return now
}

// The middle one of the slopes between all pairs of points: one odd reading
// does not move it. Per hour.
function slope(points: [minute: number, value: number][]) {
  const all = points.flatMap(([x, y], i) => points.slice(i + 1).map(([u, v]) => ((v - y) / (u - x)) * 60)).sort((a, b) => a - b)
  return all.length ? all[all.length >> 1]! : 0
}

const flat = (s: Sample): Numbers => ({
  total: s.total,
  ...Object.fromEntries(Object.entries(s.system).map(([k, v]) => [`system: ${k}`, v])),
  ...Object.fromEntries(Object.entries(s.page).filter(([k]) => k !== "types").map(([k, v]) => [`page: ${k}`, v as number])),
  ...Object.fromEntries(Object.entries(s.go).filter(([k]) => k !== "tables").map(([k, v]) => [`go: ${k}`, v as number])),
  ...Object.fromEntries(Object.entries(s.go.tables).map(([k, v]) => [`table: ${k}`, v])),
})

const n = (v: number) => (Math.abs(v) >= 1000 ? v.toFixed(0) : v.toFixed(1))
const changes = (from: Numbers = {}, to: Numbers = {}, least = 0) =>
  [...new Set([...Object.keys(from), ...Object.keys(to)])]
    .map((k) => [k, from[k] ?? 0, to[k] ?? 0] as const)
    .filter(([, a, b]) => Math.abs(b - a) > least)
    .sort((a, b) => Math.abs(b[2] - b[1]) - Math.abs(a[2] - a[1]))

function tell(samples: Sample[]) {
  const quiet = samples.filter((s) => !s.what)
  const [first, last] = [samples.find((s) => s.what === "held at first"), samples.find((s) => s.what === "held at the end")]
  const late = quiet.filter((s) => s.minute >= MINUTES / 2)
  const rows = Object.keys(Object.assign({}, ...quiet.map(flat))).map((k) => {
    const at = (list: Sample[]) => list.map((s) => [s.minute, flat(s)[k] ?? 0] as [number, number])
    return { k, from: at(quiet)[0]![1], to: at(quiet).at(-1)![1], whole: slope(at(quiet)), late: slope(at(late)) }
  })
  const moved = rows.filter((r) => r.k === "total" || Math.abs(r.to - r.from) > 0.5 || Math.abs(r.late) > 0.5)
  console.log(`\nwhat moved (MB or counts)            first    last   per hour   per hour, second half`)
  for (const r of moved.sort((a, b) => Math.abs(b.late) - Math.abs(a.late)))
    console.log(`${r.k.padEnd(34)}${n(r.from).padStart(8)}${n(r.to).padStart(8)}${n(r.whole).padStart(11)}${n(r.late).padStart(13)}`)
  if (!first || !last) return
  console.log("\nheld after a trim, first → end")
  for (const [k, a, b] of changes(flat(first), flat(last), 0.3).slice(0, 25)) console.log(`${k.padEnd(34)}${n(a).padStart(8)} → ${n(b)}`)
  console.log("\nobjects of the page, first → end")
  for (const [k, a, b] of changes(first.page.types, last.page.types, 20).slice(0, 20)) console.log(`${k.padEnd(34)}${n(a).padStart(8)} → ${n(b)}`)
}

const keep = (samples: Sample[]) => writeFileSync(`${OUT}/samples.json`, JSON.stringify(samples, null, 1))
const say = (s: Sample) =>
  console.log(
    `${s.minute.toFixed(1).padStart(5)} min  total ${n(s.total)}  page heap ${n(s.page.heapSize ?? 0)}/${n(s.page.heapCapacity ?? 0)}  go ${n(s.go.goLive!)}/${n(s.go.goInuse!)}  frames ${s.go.frames}  ${s.what}`,
  )

async function idle(app: App) {
  const began = performance.now()
  const minute = () => (performance.now() - began) / 60_000
  const samples: Sample[] = []
  const add = (s: Sample) => {
    samples.push(s)
    keep(samples)
    say(s)
  }
  await sleep(10_000)
  add(await held(app, minute(), "held at first"))
  for (let i = 1; i <= MINUTES; i++) {
    await sleep(Math.max(0, began + i * 60_000 - performance.now()))
    add(await sample(app, minute()))
  }
  add(await held(app, minute(), "held at the end"))
  tell(samples)
}

const click = async (app: App, what: string, at: string) =>
  app.click(...((await until(what, () => app.ev(at))) as [number, number]))

async function switching(app: App) {
  const samples: Sample[] = []
  const began = performance.now()
  const add = async (what: string, trimmed = false) => {
    const minute = (performance.now() - began) / 60_000
    const s = trimmed ? await held(app, minute, what) : await sample(app, minute, what)
    samples.push(s)
    keep(samples)
    say(s)
  }
  const chats = [
    ["Yuzu", "[M"],
    ["Alfred", "Tool steps done."],
  ] as const
  const open = async ([name, words]: readonly [string, string]) => {
    await click(app, name, row(name))
    await until(
      `${name}'s messages`,
      () => app.ev(`[...document.querySelectorAll("[data-index]")].some((el) => el.textContent.includes(${JSON.stringify(words)}))`),
      10_000,
    )
    await sleep(150)
  }
  for (let i = 0; i < 6; i++) await open(chats[i % 2]!)
  await sleep(60_000)
  await add("before", true)
  for (const round of [1, 2]) {
    for (let i = 0; i < SWITCHES; i++) await open(chats[i % 2]!)
    await add(`round ${round}, just after`)
    for (let i = 1; i <= 8; i++) {
      await sleep(15_000)
      await add(`round ${round}, ${i * 15} s of rest`)
    }
    await add(`round ${round} held`, true)
  }
  const at = (what: string) => flat(samples.find((s) => s.what === what)!)
  // The first round also fills caches; only what the second one adds again is lost for good.
  for (const [from, to] of [
    ["before", "round 1 held"],
    ["round 1 held", "round 2 held"],
  ] as const) {
    console.log(`\n${from} → ${to}, after ${SWITCHES} changes of chat`)
    for (const [k, a, b] of changes(at(from), at(to), 0.3).slice(0, 25)) console.log(`${k.padEnd(34)}${n(a).padStart(8)} → ${n(b)}`)
  }
}

const THREAD = `document.querySelector('[data-tp-part="transcript-thread"]')?.textContent ?? ""`

async function atWork(app: App, name: string) {
  await click(app, name, row(name))
  await sleep(1500)
  const from = await app.ev(`(${THREAD}).length`)
  await sleep(2000)
  return (await app.ev(`(${THREAD}).length`)) !== from
}

async function work(app: App) {
  const box = `(() => {
    const el = [...document.querySelectorAll("textarea")].find((el) => el.placeholder && el.getBoundingClientRect().width > 100)
    const r = el?.getBoundingClientRect()
    return r ? [r.left + 60, r.top + r.height / 2] : null
  })()`
  const seconds = (MINUTES + 5) * 60
  for (const name of WORKERS) {
    await click(app, name, row(name))
    await sleep(1200)
    await click(app, "the text box", box)
    await app.type(`work ${seconds}s please`)
    await app.press("Enter")
    await until(`${name} to answer`, () => app.ev(`(${THREAD}).includes("I traced the refund path")`), 20_000)
  }
  await click(app, "a chat at rest", row("Alfred"))
}

mkdirSync(OUT, { recursive: true })
if (mode === "demo") {
  const app = await launch({ ROVE_MYGO_MOTION: values.motion! })
  try {
    await idle(app)
  } finally {
    await app.close()
  }
} else {
  const { startBackend } = await import("./backend.ts")
  const backend = await startBackend({ bots: 1 + WORKERS.length })
  try {
    const app = await launch({ ROVE_MYGO_URL: backend.url, ROVE_MYGO_MOTION: values.motion! })
    try {
      if (mode === "switch") await switching(app)
      else {
        await work(app)
        await idle(app)
        for (const name of WORKERS) if (!(await atWork(app, name))) console.log(`${name} was not at work any more: do not use these numbers`)
      }
    } finally {
      await app.close()
    }
  } finally {
    await backend.stop()
  }
}
console.log(`\nkept in ${OUT}; the Go side: go tool pprof -top -diff_base=<first>.go.pprof <end>.go.pprof`)
