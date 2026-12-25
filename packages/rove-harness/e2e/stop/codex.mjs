import { spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { appendFileSync, mkdirSync, realpathSync } from "node:fs"
import { join } from "node:path"

if (process.argv.includes("--version")) {
  console.log("codex-cli 0.177.1")
  process.exit(0)
}
if (!process.stdin.isTTY) process.exit(0)
const home = process.env.HOME ?? ""
const cwd = realpathSync(process.cwd())
const id = randomUUID()
const now = new Date().toISOString()
const day = join(home, ".codex/sessions", ...now.slice(0, 10).split("-"))
const file = join(day, `rollout-${now.slice(0, 19).replaceAll(":", "-")}-${id}.jsonl`)
const save = (type, payload) => {
  mkdirSync(day, { recursive: true })
  appendFileSync(file, `${JSON.stringify({ timestamp: new Date().toISOString(), type, payload })}\n`)
}
const rove = join(import.meta.dirname, "../../../rove/src/cli/rove.ts")
const hook = (kind, name) => {
  const child = spawn("bun", ["--conditions=browser", rove, "hook", kind, "--engine", "codex", "--hook-version", "1"], {
    stdio: ["pipe", "ignore", "ignore"],
  })
  child.on("error", () => {})
  child.stdin.end(JSON.stringify({ session_id: id, transcript_path: file, cwd, hook_event_name: name, source: "startup" }))
}
const said = []
let draft = ""
let turn = null

function draw() {
  const cols = process.stdout.columns || 80
  const rows = process.stdout.rows || 24
  const body = ["", "  >_ OpenAI Codex (v0.177.1)", "     /work/demo", ""]
  for (const { user, reply } of said)
    body.push(...(user ? ["", `› ${user}`, ""].map((l) => `\x1b[48;2;68;68;68m${l.padEnd(cols)}\x1b[0m`) : [`• ${reply}`]), "")
  if (turn) body.push(`• Working (${Math.floor((Date.now() - turn.at) / 1000)}s • esc to interrupt)`, "")
  const rule = "─".repeat(cols)
  const box = draft.match(new RegExp(`.{1,${cols - 3}}`, "g")) ?? ["\x1b[2mAsk Codex to do anything\x1b[0m"]
  const foot = [rule, ...box.map((l, i) => (i ? "  " : "\x1b[1m›\x1b[0m ") + l), rule, "  gpt-demo low · /work/demo", "  ← for agents"]
  const lines = [...body.slice(-(rows - foot.length)), ...foot]
  while (lines.length < rows) lines.splice(lines.length - foot.length, 0, "")
  process.stdout.write(`\x1b[?2026h${lines.map((l, i) => `\x1b[${i + 1};1H\x1b[0m\x1b[2K${l}`).join("")}\x1b[?2026l`)
}
function ask(text) {
  appendFileSync(join(home, "asked.jsonl"), `${JSON.stringify(text)}\n`)
  const mine = { at: Date.now(), text, turn_id: randomUUID() }
  turn = mine
  said.push({ user: text })
  if (said.length === 1) save("session_meta", { session_id: id, id, timestamp: now, cwd, originator: "codex-tui", cli_version: "0.177.1", source: "cli" })
  save("event_msg", { type: "task_started", turn_id: mine.turn_id })
  save("response_item", { type: "message", id: `msg_${randomUUID()}`, role: "user", content: [{ type: "input_text", text }] })
  hook("turn-start", "UserPromptSubmit")
  if (!text.includes("take your time")) setTimeout(() => turn === mine && answer(mine), 800)
}
function answer({ text, turn_id }) {
  const reply = `Answered: ${text}`
  save("response_item", { type: "message", status: "completed", id: `msg_${randomUUID()}`, role: "assistant", content: [{ type: "output_text", text: reply }] })
  save("event_msg", { type: "task_complete", turn_id, last_agent_message: reply })
  said.push({ reply })
  turn = null
  draw()
  hook("turn-complete", "Stop")
}
function escape() {
  if (!turn) {
    draft = ""
    return
  }
  const { text, turn_id } = turn
  save("event_msg", { type: "turn_aborted", turn_id, reason: "interrupted" })
  turn = null
  setTimeout(() => {
    draft = text + draft
    draw()
  }, 300)
}
process.stdin.setRawMode(true)
process.stdout.write("\x1b[?1049h\x1b[?1004h\x1b[?2004h\x1b[2J")
let pasting = false
process.stdin.on("data", (chunk) => {
  let raw = chunk.toString("utf8")
  if (raw === "\x1b") {
    escape()
    raw = ""
  }
  while (raw) {
    const seq = /^\x1b(\[[?<\d;]*[A-Za-z~]|\][^\x07\x1b]*(\x07|\x1b\\)|.)/.exec(raw)?.[0]
    if (seq) {
      if (seq === "\x1b[200~" || seq === "\x1b[201~") pasting = seq === "\x1b[200~"
      raw = raw.slice(seq.length)
      continue
    }
    if (raw[0] === "\x03") process.exit(0)
    if (raw[0] === "\r" && !pasting) {
      const text = draft.trim()
      if (text && !turn) {
        draft = ""
        ask(text)
      }
    } else draft += raw[0]
    raw = raw.slice(1)
  }
  draw()
})
process.stdout.on("resize", draw)
setInterval(() => turn && draw(), 1000)
hook("session-start", "SessionStart")
draw()
