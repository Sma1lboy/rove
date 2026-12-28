import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { loadavg } from "node:os"
import { type App, launch, sleep, until } from "./app.ts"
import { startBackend } from "./backend.ts"
import { FILES, openFiles, press, reading, reopened } from "./editing-live.ts"

const SESSION = "Page the audit log"
const SOURCE = Array.from({ length: 10_000 }, (_, i) => `export const value${i} = compute(${i}, "row ${i}") // 第 ${i} 行`).join("\n")
const SECTION = (i: number) =>
  `## Section ${i}\n\nParagraph ${i} has **bold**, \`code\`, a [link](https://example.com/${i}) and 中文混排, long enough to wrap over more than one line of the page.\n\n- first ${i}\n- second ${i}\n\n\`\`\`ts\nexport const item${i} = ${i}\n\`\`\`\n`
let MARKDOWN = "# Big\n\n"
for (let i = 0; MARKDOWN.length < 300_000; i++) MARKDOWN += `${SECTION(i)}\n`

type Span = { name: string; from: number; to: number; note: string }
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
const frameAfter = (all: Span[], at: number) => all.find((s) => s.name === "after" && s.from >= at)

const footprint = (pid: number) => {
  const said = spawnSync("footprint", [String(pid)], { encoding: "utf8" }).stdout
  const found = /phys_footprint: ([\d.]+) (KB|MB|GB)/.exec(said)
  return found ? Math.round(Number(found[1]) * { KB: 1 / 1024, MB: 1, GB: 1024 }[found[2] as "MB"]) : 0
}

async function typing(app: App) {
  await spans(app)
  for (const letter of "the quick brown fox jumps over the lazy dog") {
    await app.type(letter)
    await sleep(110)
  }
  const all = await spans(app)
  const ms = all
    .filter((s) => s.name === "input" && s.note === "text")
    .flatMap((key) => {
      const applied = all.findLast((s) => s.name === "apply" && s.from >= key.from && s.from < key.from + 90 && Number(s.note) > 0)
      const frame = applied && frameAfter(all, applied.to)
      return frame ? [frame.from - key.from] : []
    })
    .sort((a, b) => a - b)
  const at = (share: number) => ms[Math.min(ms.length - 1, Math.floor(ms.length * share))]?.toFixed(1)
  return `typing n ${ms.length} p50 ${at(0.5)} p95 ${at(0.95)} max ${at(1)} ms`
}

const backend = await startBackend({ messages: 20 })
try {
  const { taskId, cwd } = backend.taskOf(SESSION)
  const { dir } = backend.api(["doc-list", "--task-id", taskId])
  mkdirSync(dir, { recursive: true })
  writeFileSync(`${dir}/big.md`, MARKDOWN)
  writeFileSync(`${cwd}/big.ts`, SOURCE)
  for (const [name, editor] of [["big.ts", ".cm-content"], ["big.md", ".ProseMirror"]] as const) {
    const app = await launch({ ROVE_MYGO_URL: backend.url, ROVE_MYGO_LATENCY: "latency" })
    try {
      await sleep(2500)
      await openFiles(app, SESSION, name)
      await sleep(7000)
      const before = footprint(app.pid)
      await press(app, name, reading(name))
      await sleep(4000)
      const viewed = footprint(app.pid)
      const at = (await until("Edit", () => app.ev(reading("Edit")), 15_000)) as [number, number]
      await spans(app)
      await app.ev(`(globalThis.__goal = { name: "open", ok: () => (document.querySelector("${editor}")?.textContent.length ?? 0) > 200 }, 1)`)
      await app.click(...at)
      await sleep(6000)
      const all = await spans(app)
      const [from, end] = [all.find((s) => s.name === "input")!, all.find((s) => s.name === "goal")!]
      const frame = end && frameAfter(all, end.to)
      const longest = Math.max(...all.filter((s) => s.name === "task").map((s) => s.to - s.from))
      const open = footprint(app.pid)
      const spot = (await app.ev(`(() => { const r = document.querySelector("${editor} p, ${editor} .cm-line").getBoundingClientRect(); return [r.left + 60, r.top + 9] })()`)) as [number, number]
      await app.click(...spot)
      await sleep(500)
      const typed = await typing(app)
      await sleep(3000)
      const used = footprint(app.pid)
      const closed: number[] = []
      for (let round = 0; round < 3; round++) {
        await press(app, "the tab's close button", FILES.close(name))
        await sleep(9000)
        closed.push(footprint(app.pid))
        if (round < 2) await reopened(app, name)
      }
      console.log(`${name}: opened in ${frame ? (frame.from - from.from).toFixed(0) : "?"} ms (longest task ${longest.toFixed(0)} ms); ${typed}; MB before ${before}, viewed ${viewed}, editing ${open}, after typing ${used}, closed ${closed.join(", then ")}; load ${loadavg()[0]!.toFixed(1)}`)
      const errors = app.log().split("\n").filter((said) => /error/.test(said))
      if (errors.length) console.log(errors.slice(0, 5).join("\n"))
    } finally {
      await app.close()
    }
  }
} finally {
  await backend.stop()
}
process.exit()
