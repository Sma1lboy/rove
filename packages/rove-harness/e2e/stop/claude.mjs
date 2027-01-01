import { spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { appendFileSync, existsSync, mkdirSync, realpathSync } from "node:fs"
import { join } from "node:path"

const args = process.argv.slice(2)
if (args.includes("--version")) {
  console.log("2.1.358 (Claude Code)")
  process.exit(0)
}
if (!process.stdin.isTTY || args.includes("-p") || args.includes("--print")) process.exit(0)
const home = process.env.HOME ?? ""
const cwd = realpathSync(process.cwd())
const id = args[args.indexOf("--session-id") + 1] ?? randomUUID()
const dir = join(home, ".claude/projects", cwd.replace(/[^a-zA-Z0-9]/g, "-"))
const file = join(dir, `${id}.jsonl`)
const save = (role, content, parentUuid) => {
  const uuid = randomUUID()
  mkdirSync(dir, { recursive: true })
  const row = { type: role, uuid, parentUuid, isSidechain: false, sessionId: id, cwd, timestamp: new Date().toISOString(), message: { role, content } }
  appendFileSync(file, `${JSON.stringify(row)}\n`)
  return uuid
}
const rove = join(import.meta.dirname, "../../../rove/src/cli/rove.ts")
const hook = (kind, name) => {
  const child = spawn("bun", ["--conditions=browser", rove, "hook", kind, "--engine", "claude", "--hook-version", "1"], {
    stdio: ["pipe", "ignore", "ignore"],
  })
  child.on("error", () => {})
  child.stdin.end(JSON.stringify({ session_id: id, transcript_path: file, cwd, hook_event_name: name, source: "startup" }))
}
const said = []
let leaf = null
let draft = ""
let turn = null

function draw() {
  const cols = process.stdout.columns || 80
  const rows = process.stdout.rows || 24
  const body = [" ▐▛███▛█   Claude Code v2.1.358", "▝▜██████▀  demo", " ▝▝   ▝▝   /work/demo", ""]
  for (const { user, reply } of said) body.push(user ? `\x1b[48;2;55;55;55m${`❯ ${user}`.padEnd(cols)}\x1b[0m` : `⏺ ${reply}`, "")
  if (turn) body.push("✻ Gitifying… ", "")
  const rule = "─".repeat(cols)
  const box = draft.match(new RegExp(`.{1,${cols - 3}}`, "g")) ?? [""]
  const footer = `  ⏵⏵ bypass permissions on (shift+tab to cycle)${turn ? " · esc to interrupt" : ""}`
  const foot = [rule, ...box.map((l, i) => (i ? "  " : "❯\u00a0") + l), rule, footer]
  const lines = [...body.slice(-(rows - foot.length)), ...foot]
  while (lines.length < rows) lines.push("")
  process.stdout.write(`\x1b[?2026h${lines.map((l, i) => `\x1b[${i + 1};1H\x1b[0m\x1b[2K${l}`).join("")}\x1b[?2026l`)
}
function ask(text) {
  appendFileSync(join(home, "asked.jsonl"), `${JSON.stringify(text)}\n`)
  const mine = { text, before: leaf }
  turn = mine
  said.push({ user: text })
  leaf = save("user", text, leaf)
  hook("turn-start", "UserPromptSubmit")
  if (text.includes("until told")) {
    const wait = setInterval(() => {
      if (turn === mine && !existsSync(join(home, "told"))) return
      clearInterval(wait)
      if (turn === mine) answer(text)
    }, 50)
  } else if (!text.includes("take your time")) setTimeout(() => turn === mine && answer(text), 800)
}
function answer(text) {
  const reply = `Answered: ${text}`
  leaf = save("assistant", [{ type: "text", text: reply }], leaf)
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
  if (turn.stopping) return
  const { text, before } = turn
  turn.stopping = setInterval(() => {
    if (!existsSync(join(home, `let-go-${text.split(":")[0]}`))) return
    clearInterval(turn.stopping)
    turn = null
    leaf = before
    said.pop()
    draft = text
    draw()
  }, 20)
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
hook("session-start", "SessionStart")
draw()
