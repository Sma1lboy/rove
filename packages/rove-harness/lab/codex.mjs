import { spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { appendFileSync, mkdirSync, realpathSync } from "node:fs"
import { join } from "node:path"

if (process.argv.includes("--version")) {
  console.log("codex-cli 0.177.1")
  process.exit(0)
}
if (!process.stdin.isTTY) process.exit(0)
const HOME = process.env.HOME ?? ""
const cwd = realpathSync(process.cwd())
const id = randomUUID()
const now = new Date()
const day = join(HOME, ".codex/sessions", String(now.getFullYear()), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0"))
const file = join(day, `rollout-${now.toISOString().slice(0, 19).replaceAll(":", "-")}-${id}.jsonl`)
const truth = (row) => appendFileSync(join(HOME, "engine-times.jsonl"), `${JSON.stringify({ t: Date.now(), ...row })}\n`)
const save = (type, payload) => {
  mkdirSync(day, { recursive: true })
  appendFileSync(file, `${JSON.stringify({ timestamp: new Date().toISOString(), type, payload })}\n`)
}
const rove = join(import.meta.dirname, "../../rove/src/cli/rove.ts")
const hook = (kind, name) => {
  const child = spawn("bun", ["--conditions=browser", rove, "hook", kind, "--engine", "codex", "--hook-version", "1"], { stdio: ["pipe", "ignore", "ignore"] })
  child.on("error", () => {})
  child.stdin.end(JSON.stringify({ session_id: id, transcript_path: file, cwd, hook_event_name: name, source: "startup" }))
}
const FACTS = ["A river starts high in the hills", "Rain and snow feed it through the year", "Small streams join it on the way down", "The water carries sand and stones", "It cuts a valley over a very long time", "Trees along the bank hold the soil", "Fish rest where the current is slow", "Towns grew up beside the crossings"]
const replyFor = (n) => [0, 1, 2].map((p) => FACTS.map((f, i) => `${f}. (m${String(p * 8 + i + 1).padStart(2, "0")})`).join(" ")).map((para, p) => (p ? para : `Answer ${n} about the river. ${para}`))
let asked = 0
const said = []
let draft = ""
let turn = null

const wrap = (text, width) => {
  const out = [""]
  for (const word of text.split(" ")) {
    if (out.at(-1) && out.at(-1).length + 1 + word.length > width) out.push(word)
    else out[out.length - 1] += (out.at(-1) ? " " : "") + word
  }
  return out
}
const band = (text, cols) => `\x1b[38;2;238;238;238;48;2;68;68;68m${text.padEnd(cols)}\x1b[0m`
function draw() {
  const cols = process.stdout.columns || 80
  const rows = process.stdout.rows || 24
  const body = ["", "  >_ OpenAI Codex (v0.177.1)", "     /work/demo", ""]
  for (const item of said) {
    if (item.user) body.push(...["", ...wrap(item.user, cols - 3).map((l, i) => (i ? "  " : "› ") + l), ""].map((l) => band(l, cols)), "")
    else for (const [p, para] of item.reply.entries()) body.push(...wrap(para, cols - 2).map((l, i) => (p || i ? "  " : "• ") + l), "")
    if (item.done) body.push("  Worked for 9s • 6:57 PM", "")
  }
  const secs = turn ? Math.floor((Date.now() - turn.at) / 1000) : 0
  if (turn && !turn.writing) body.push(`• Working (${secs}s • esc to interrupt)`, "")
  const rule = "─".repeat(cols)
  const box = draft ? wrap(draft, cols - 3).slice(-4) : ["\x1b[2mAsk Codex to do anything\x1b[0m"]
  const hint = turn?.writing ? "  ← for agents · esc to interrupt" : cols < 60 ? "  ← for agents" : "  ← for agents · ? for shortcuts"
  const foot = [rule, ...box.map((l, i) => (i ? "  " : "\x1b[1m›\x1b[0m ") + l), rule, "  gpt-demo low · /work/demo", hint]
  const lines = [...body.slice(-(rows - foot.length)), ...foot]
  while (lines.length < rows) lines.splice(lines.length - foot.length, 0, "")
  process.stdout.write(`\x1b[?2026h${lines.map((l, i) => `\x1b[${i + 1};1H\x1b[0m${l}\x1b[K`).join("")}\x1b[?2026l`)
}
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms))
async function answer(text) {
  turn = { at: Date.now(), writing: false }
  truth({ k: "start", text })
  said.push({ user: text.replace(/\s+/g, " ") })
  while (said.length > 6) said.shift()
  if (said.length === 1 || !answer.ran) save("session_meta", { session_id: id, id, timestamp: now.toISOString(), cwd, originator: "codex-tui", cli_version: "0.177.1", source: "cli" })
  answer.ran = true
  const turnId = randomUUID()
  save("event_msg", { type: "task_started", turn_id: turnId })
  save("response_item", { type: "message", id: `msg_${randomUUID()}`, role: "user", content: [{ type: "input_text", text }] })
  save("event_msg", { type: "item_completed", thread_id: id, turn_id: turnId, item: { type: "UserMessage", id: randomUUID(), content: [{ type: "text", text }] } })
  hook("turn-start", "UserPromptSubmit")
  draw()
  const mine = turn
  const spin = setInterval(draw, 1000)
  await sleep(1500)
  mine.writing = true
  const item = { reply: [""] }
  said.push(item)
  const words = replyFor(++asked).flatMap((para, p) => para.split(" ").map((w, i) => ({ w, p, first: i === 0 })))
  for (let i = 0; i < words.length && turn === mine; i += 7) {
    const now = words.slice(i, i + 7)
    for (const { w, p, first } of now) item.reply[p] = first ? w : `${item.reply[p]} ${w}`
    draw()
    for (const { w } of now) if (/^\(m\d\d\)$/.test(w)) truth({ k: "mark", m: w })
    await sleep(200)
  }
  clearInterval(spin)
  const full = item.reply.join("\n\n")
  save("event_msg", { type: "item_completed", thread_id: id, turn_id: turnId, item: { type: "AgentMessage", id: `msg_${randomUUID()}`, content: [{ type: "Text", text: full }] } })
  save("response_item", { type: "message", status: "completed", id: `msg_${randomUUID()}`, role: "assistant", content: [{ type: "output_text", text: full }] })
  save("event_msg", { type: "task_complete", turn_id: turnId, last_agent_message: full })
  item.done = true
  turn = null
  draw()
  truth({ k: "end" })
  hook("turn-complete", "Stop")
}
process.stdin.setRawMode(true)
process.stdout.write("\x1b[?1049h\x1b[?1004h\x1b[?2004h\x1b[2J")
let raw = ""
let pasting = false
process.stdin.on("data", (chunk) => {
  raw += chunk.toString("utf8")
  while (raw) {
    if (raw.startsWith("\x1b[200~")) {
      pasting = true
      raw = raw.slice(6)
    } else if (raw.startsWith("\x1b[201~")) {
      pasting = false
      raw = raw.slice(6)
    } else if (raw[0] === "\x1b") {
      const seq = /^\x1b(\[[?<\d;]*[A-Za-z~]|\][^\x07\x1b]*(\x07|\x1b\\)|.)/.exec(raw)
      if (!seq) break
      raw = raw.slice(seq[0].length)
    } else if (raw[0] === "\r" && !pasting) {
      raw = raw.slice(1)
      if (draft && !turn) {
        const text = draft
        draft = ""
        void answer(text)
      }
    } else {
      if (raw[0] === "\x03") process.exit(0)
      draft += raw[0]
      raw = raw.slice(1)
    }
  }
  draw()
})
process.stdout.on("resize", draw)
hook("session-start", "SessionStart")
draw()
const first = process.argv.slice(2).find((a) => a.includes("PING"))
if (first) setTimeout(() => void answer(first), 1500)
