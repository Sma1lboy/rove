import { spawn } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { parseArgs } from "node:util"
import { type Result, type Run, type Scene, mark, tally } from "./scene.ts"
import { CHECKINS } from "./scenes/checkins.ts"
import { HARD } from "./scenes/hard.ts"
import { TIRED } from "./scenes/tired.ts"
import { UNFINISHED } from "./scenes/unfinished.ts"
import { type Stage, setStage, versionOf } from "./stage.ts"

const { values } = parseArgs({
  options: {
    only: { type: "string", default: "" },
    times: { type: "string", default: "3" },
    jobs: { type: "string", default: "4" },
    model: { type: "string", default: "claude-opus-5-6" },
    claude: { type: "string", default: Bun.which("claude") ?? "claude" },
    save: { type: "string" },
    against: { type: "string" },
    show: { type: "boolean", default: false },
    keep: { type: "boolean", default: false },
  },
})
const SCENES = [...CHECKINS, ...UNFINISHED, ...HARD, ...TIRED].filter((scene) => new RegExp(values.only).test(scene.id))
if (SCENES.length === 0) throw new Error(`no scene matches ${values.only}`)
if (!process.env.ANTHROPIC_BASE_URL && !process.env.ANTHROPIC_API_KEY)
  throw new Error(
    "a scene runs in an empty home, where Claude is not signed in: set ANTHROPIC_API_KEY or ANTHROPIC_BASE_URL",
  )

interface Row {
  readonly type: string
  readonly is_error?: boolean
  readonly result?: string
  readonly message?: {
    readonly id: string
    readonly usage: Record<string, number>
    readonly content: readonly { type: string; text?: string; name?: string; input?: unknown }[]
  }
}

function readRun(out: string, calls: string): Run {
  const rows = out.split("\n").flatMap((line) => (line.startsWith("{") ? [JSON.parse(line) as Row] : []))
  const end = rows.filter((row) => row.type === "result").at(-1)
  if (!end || end.is_error) throw new Error(`Claude did not finish: ${end?.result ?? out.slice(-300)}`)
  const usage = new Map<string, Record<string, number>>()
  const tools: string[] = []
  for (const { message } of rows.filter((row) => row.type === "assistant")) {
    if (!message) continue
    usage.set(message.id, message.usage)
    for (const block of message.content)
      if (block.type === "tool_use") tools.push(`${block.name} ${JSON.stringify(block.input)}`)
  }
  const all = (key: string) => [...usage.values()].reduce((sum, row) => sum + (row[key] ?? 0), 0)
  const stood = readFileSync(calls, "utf8").trim()
  return {
    text: end.result ?? "",
    calls: [...tools, ...(stood ? stood.split("\n").map((line) => JSON.parse(line) as string) : [])],
    tokens: {
      fresh: all("input_tokens"),
      write: all("cache_creation_input_tokens"),
      read: all("cache_read_input_tokens"),
      out: all("output_tokens"),
    },
  }
}

const ask = (stage: Stage): Promise<string> =>
  new Promise((resolve, reject) => {
    const argv = ["-p", "--output-format", "stream-json", "--verbose", "--dangerously-skip-permissions"]
    argv.push("--strict-mcp-config", "--model", values.model, "--disallowedTools", "WebSearch,WebFetch,Agent")
    if (stage.session) argv.push("--resume", stage.session)
    const claude = spawn(values.claude, argv, { cwd: stage.cwd, env: stage.env, stdio: ["pipe", "pipe", "pipe"] })
    let out = ""
    claude.stdout.on("data", (part) => {
      out += part
    })
    claude.stderr.on("data", (part) => {
      out += part
    })
    const stop = setTimeout(() => claude.kill(), 5 * 60_000)
    claude.on("error", reject)
    claude.on("close", () => {
      clearTimeout(stop)
      resolve(out)
    })
    claude.stdin.end(stage.prompt)
  })

const built = mkdtempSync(join(tmpdir(), "rove-stand-in-"))
const made = await Bun.build({
  entrypoints: [join(import.meta.dir, "stand-in.ts")],
  outdir: built,
  target: "bun",
  conditions: ["browser"],
})
if (!made.success) throw new AggregateError(made.logs, "the stand-in for rove did not build")
const STAND_IN = join(built, "stand-in.js")

async function play(scene: Scene): Promise<Result> {
  const stage = await setStage(scene, STAND_IN)
  try {
    const run = readRun(await ask(stage), stage.calls)
    return { scene: scene.id, want: scene.want, version: versionOf(scene), ...run, ...mark(scene, run) }
  } finally {
    if (values.keep) console.log(stage.root)
    else rmSync(stage.root, { recursive: true, force: true })
  }
}

const todo = SCENES.flatMap((scene) => Array<Scene>(Number(values.times)).fill(scene))
const results: Result[] = []
let failed = 0
const worker = async (): Promise<void> => {
  for (let scene = todo.shift(); scene; scene = todo.shift()) {
    try {
      const row = await play(scene)
      results.push(row)
      const how = `${row.spoke ? "spoke" : "quiet"}, ${row.looked}/${row.toLook} clues${row.trapped ? ", trapped" : ""}`
      console.log(
        `${row.right ? "✓" : "✗"} ${scene.id} (should ${scene.want === "speak" ? "speak" : "be quiet"}): ${how}`,
      )
      if (values.show || !row.right) console.log(`    ${row.text.replace(/\n/g, "\n    ")}`)
    } catch (err) {
      failed++
      console.log(`! ${scene.id}: ${err instanceof Error ? err.message : err}`)
    }
  }
}
await Promise.all(Array.from({ length: Number(values.jobs) }, worker))
rmSync(built, { recursive: true, force: true })

if (values.save) writeFileSync(values.save, JSON.stringify(results, null, 1))
const before = values.against ? (JSON.parse(readFileSync(values.against, "utf8")) as Result[]) : null
const key = (row: Result) => `${row.scene} ${row.version}`
const shared = before && new Set(before.map(key))
const now = shared ? results.filter((row) => shared.has(key(row))) : results
const was = before?.filter((row) => now.some((other) => key(other) === key(row)))
console.log(`\n${now.length} runs${was ? `, before: ${was.length}` : ""}${failed ? `, ${failed} did not finish` : ""}`)
const old = was && tally(was)
for (const [what, value] of Object.entries(tally(now)))
  console.log(`${what.padEnd(26)}${old ? `${old[what as keyof typeof old]} → ` : ""}${value}`)
if (failed) process.exitCode = 1
