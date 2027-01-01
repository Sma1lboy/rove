import { appendFileSync, readFileSync } from "node:fs"
import { launch, sleep, until } from "./app.ts"
import { PLAIN_CHAT, startBackend } from "./backend.ts"
import { row } from "./probe.ts"
import type { Report } from "./report.ts"

// The three workers rove-web starts, spoken to with its own messages.
const DRAW = `new Promise((ok) => {
  const worker = new Worker(new URL("./mermaid-worker.ts", "http://x/"))
  worker.onerror = (e) => ok({ error: e.message })
  worker.onmessage = ({ data }) => {
    if (data.ready) return worker.postMessage({ id: 1, order: { source: "graph TD\\n  A[Start] --> B{Ok?}\\n  B -->|yes| C[Done]", colors: { background: "#111111" }, maxSource: 50000 } })
    globalThis.__mm = worker
    ok(data.drawing ? { width: data.drawing.width, height: data.drawing.height, svg: data.drawing.src.startsWith("data:image/svg+xml") } : data)
  }
  worker.postMessage({ file: "mermaid/dist/mermaid.min.js" })
})`
const FIND = `new Promise((ok) => {
  const worker = new Worker(new URL("./find.worker.ts", "http://x/"))
  worker.onerror = (e) => ok(e.message)
  worker.onmessage = ({ data }) => {
    if (data === "ready") return
    worker.terminate()
    ok(data.constructor.name + " " + [...data].join())
  }
  worker.postMessage({ text: "ab ab ab", ask: { search: "ab", caseSensitive: false, regexp: false, wholeWord: false, wordChars: "" } })
})`
const TABLE = `new Promise((ok) => {
  const worker = new Worker(new URL("./data.worker.ts", "http://x/"))
  worker.onerror = (e) => ok(e.message)
  worker.onmessage = ({ data }) => {
    worker.terminate()
    ok(data.failed ?? JSON.stringify(data.reply.table).slice(0, 300))
  }
  worker.postMessage({ id: 1, ask: { op: "table", path: "a.csv", bytes: new TextEncoder().encode("name,n\\n中文,1\\nb,2\\n"), whole: true, encoding: "auto", delimiter: "auto" } })
})`
const BUSY = `new Promise((ok) => {
  globalThis.__busy = new Worker(new URL("./find.worker.ts", "http://x/"))
  globalThis.__busy.onmessage = () => { globalThis.__busy.postMessage({ text: "a".repeat(40) + "b", ask: { search: "(a+)+$", regexp: true, caseSensitive: false, wholeWord: false, wordChars: "" } }); ok(1) }
})`

const threads = (pid: number) =>
  Bun.spawnSync(["sample", String(pid), "1", "-file", "/dev/stdout"])
    .stdout.toString()
    .match(/rove-worker/g)?.length ?? 0
const footprint = (pid: number) => {
  const said = Bun.spawnSync(["vmmap", "--summary", String(pid)]).stdout.toString()
  const [, n, unit] = /Physical footprint: +([\d.]+)([MG])/.exec(said)!
  return Number(n) * (unit === "G" ? 1024 : 1)
}

export async function checkWorker(report: Report) {
  const app = await launch()
  try {
    report.add("worker: none is made until asked for", !/worker \d+: /.test(app.log()))
    await sleep(3000)
    const unused = footprint(app.pid)
    const drawn = await app.ev(DRAW)
    const held = footprint(app.pid)
    await app.ev("__mm.terminate()")
    await sleep(5000)
    const freed = footprint(app.pid)
    report.add(
      "worker: MB before the first one, with Mermaid drawn, 5 s after terminate",
      freed < held,
      [unused, held, freed].map((mb) => mb.toFixed(0)).join(" / "),
    )
    report.add(
      "worker: Mermaid draws off the page's thread",
      drawn.svg === true && drawn.width > 50,
      JSON.stringify(drawn),
    )
    const found = await app.ev(FIND)
    report.add("worker: find returns its typed array", found === "Uint32Array 0,2,3,5,6,8", String(found))

    const table = String(await app.ev(TABLE))
    report.add("worker: a table is read from bytes", table.includes("中文"), table)

    await sleep(1500)
    const calm = footprint(app.pid)
    report.add("worker: finished ones leave no thread", threads(app.pid) === 0)
    await app.ev(BUSY)
    await sleep(1500)
    const busy = threads(app.pid)
    const began = performance.now()
    const answered = await app.ev("1 + 1")
    report.add("worker: a busy one does not hold up the page", answered === 2 && performance.now() - began < 200)
    await app.ev("__busy.terminate()")
    await until("the thread to end", () => threads(app.pid) === 0, 8000)
    report.add("worker: terminate ends a script that never returns, and its thread", busy > 0, `${busy} → 0 threads`)

    for (let i = 0; i < 8; i++) {
      await app.ev(DRAW)
      await app.ev("__mm.terminate()")
    }
    // JavaScriptCore hands freed pages back when its scavenger gets to them, later on a busy machine.
    const stopped = performance.now()
    let after = footprint(app.pid)
    while (after - calm >= 80 && performance.now() - stopped < 30_000) {
      await sleep(1000)
      after = footprint(app.pid)
    }
    const waited = ((performance.now() - stopped) / 1000).toFixed(0)
    const machines = [...app.log().matchAll(/machine freed, (\d+) left/g)].at(-1)?.[1]
    report.add(
      "worker: a stopped one gives its memory back",
      after - calm < 80 && threads(app.pid) === 0 && machines === "0",
      `${calm.toFixed(0)} → ${after.toFixed(0)} MB after 8 more, read ${waited} s later, ${threads(app.pid)} threads and ${machines} machines left`,
    )
  } catch (error) {
    report.add(
      "worker",
      false,
      `${error}\n${app
        .log()
        .split("\n")
        .filter((l) => /worker|error/i.test(l))
        .slice(-12)
        .join("\n")}`,
    )
  } finally {
    await app.close()
  }
  await report.guard("worker", () => walkChat(report))
}

const REPLY = "```mermaid\ngraph TD\n  A[Start] --> B{Ok?}\n  B -->|yes| C[Done]\n```\n"
const DIAGRAM = `document.querySelector("img[src^='data:image/svg']")`

// The diagram in a chat, the way a person meets it.
async function walkChat(report: Report) {
  const backend = await startBackend({ messages: 2 })
  const app = await launch({ ROVE_MYGO_URL: backend.url })
  try {
    await app.click(...((await until("the chat's row", () => app.ev(row(PLAIN_CHAT)))) as [number, number]))
    await sleep(2000)
    const glob = new Bun.Glob(`**/.claude/projects/*-${PLAIN_CHAT.toLowerCase()}/*.jsonl`)
    const file = [...glob.scanSync({ cwd: backend.root, dot: true, absolute: true })][0]!
    const last = JSON.parse(readFileSync(file, "utf8").trim().split("\n").pop()!)
    const message = { ...last.message, role: "assistant", id: "msg_mermaid", content: [{ type: "text", text: REPLY }] }
    const line = { ...last, type: "assistant", uuid: crypto.randomUUID(), timestamp: new Date().toISOString(), message }
    appendFileSync(file, `${JSON.stringify(line)}\n`)
    const svg = (await until(
      "the diagram",
      () => app.ev(`${DIAGRAM} && decodeURIComponent(${DIAGRAM}.src)`),
      20_000,
    )) as string
    const fills = new Set([...svg.matchAll(/fill="(#[0-9a-f]{6})"/g)].map((m) => m[1]))
    report.add("worker: a chat's Mermaid block is drawn, in the theme's colours", fills.size > 2, [...fills].join(" "))
  } finally {
    await app.close()
    await backend.stop()
  }
}
