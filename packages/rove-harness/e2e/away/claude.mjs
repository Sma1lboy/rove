import { randomUUID } from "node:crypto"
import { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { createInterface } from "node:readline"

const args = process.argv.slice(2)
const streaming = args.includes("--input-format")
if (!streaming && (args.includes("-p") || args.includes("--print"))) process.exit(0)
const pick = (flag) => {
  const at = args.indexOf(flag)
  return at >= 0 ? args[at + 1] : undefined
}
const session = pick("--session-id") ?? pick("--resume") ?? (streaming ? randomUUID() : undefined)
const cwd = realpathSync(process.cwd())
const dir = join(process.env.HOME ?? "", ".claude", "projects", cwd.replace(/[^a-zA-Z0-9]/g, "-"))
let n = 0

function submit(text, message = { role: "user", content: text }) {
  if (!text || !session) return
  mkdirSync(dir, { recursive: true })
  const record = {
    type: message.role,
    uuid: `${session}-typed-${Date.now()}-${n++}`,
    sessionId: session,
    cwd,
    timestamp: new Date().toISOString(),
    message,
  }
  appendFileSync(join(dir, `${session}.jsonl`), `${JSON.stringify(record)}\n`)
}

function stream() {
  const model = "claude-sonnet-5-5"
  const out = (o) => process.stdout.write(`${JSON.stringify(o)}\n`)
  const ok = (request_id, response) => out({ type: "control_response", response: { subtype: "success", request_id, response } })
  let started = false
  createInterface({ input: process.stdin }).on("line", (raw) => {
    let msg
    try {
      msg = JSON.parse(raw)
    } catch {
      return
    }
    if (msg.type === "control_request") {
      const init = msg.request?.subtype === "initialize"
      ok(msg.request_id, init ? { commands: [], models: [], account: {}, output_style: "default", available_output_styles: ["default"] } : {})
      return
    }
    if (msg.type !== "user") return
    if (!started) {
      started = true
      out({ type: "system", subtype: "init", session_id: session, cwd, model, tools: [], mcp_servers: [], slash_commands: [], permissionMode: "default", apiKeySource: "none", output_style: "default", uuid: randomUUID() })
    }
    const said = msg.message?.content
    const text = typeof said === "string" ? said : (said ?? []).map((p) => p.text ?? "").join("")
    submit(text)
    const reply = { id: `msg_${randomUUID()}`, type: "message", role: "assistant", model, content: [{ type: "text", text: "(stand-in reply)" }], stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 } }
    submit("(stand-in reply)", reply)
    out({ type: "assistant", message: reply, parent_tool_use_id: null, session_id: session, uuid: randomUUID() })
    out({ type: "result", subtype: "success", is_error: false, duration_ms: 1, duration_api_ms: 1, num_turns: 1, result: "(stand-in reply)", session_id: session, total_cost_usd: 0, usage: { input_tokens: 1, output_tokens: 1 }, uuid: randomUUID() })
  })
}

function tty() {
  const rule = "─".repeat(40)
  const prompt = process.env.ROVE_STAND_IN_BOX ? `${rule}\r\n❯ \r\n${rule}\x1b[1A\r\x1b[2C` : "> "
  if (process.env.ROVE_STAND_IN_TITLE) process.stdout.write(`\x1b]0;✳ ${process.env.ROVE_STAND_IN_TITLE}\x07`)
  process.stdout.write(`A stand-in for Claude Code.\r\n\x1b[?2004h${prompt}`)
  if (process.stdin.isTTY) process.stdin.setRawMode(true)
  let line = ""
  let pending = ""
  let pasting = false
  process.stdin.on("data", (chunk) => {
    pending += chunk.toString("utf8")
    const pasted = pending.includes("\x1b[201~")
    for (;;) {
      const esc = pending.indexOf("\x1b")
      const cut = esc >= 0 ? esc : pending.length
      for (const ch of pending.slice(0, cut)) {
        if (pasting && (ch === "\r" || ch === "\n")) {
          line += "\n"
          process.stdout.write("\r\n")
        } else if (ch === "\r" || ch === "\n") {
          process.stdout.write("\r\n")
          submit(line.trim())
          line = ""
          process.stdout.write(prompt)
        } else if (ch === "\x03") process.exit(0)
        else if (ch === "\x1c") process.exit(42)
        else if (ch === "\x7f") line = line.slice(0, -1)
        else if (ch >= " ") {
          line += ch
          process.stdout.write(ch)
        }
      }
      pending = pending.slice(cut)
      const seq = /^\x1b(\[[0-9;?]*[ -/]*[@-~]|[^[])/.exec(pending)
      if (!seq) break
      if (seq[0] === "\x1b[200~") pasting = true
      if (seq[0] === "\x1b[201~") pasting = false
      pending = pending.slice(seq[0].length)
    }
    if (pasted && line && session) {
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, `${session}.pasted`), line)
    }
  })
}

const refusal = join(process.env.HOME ?? "", "claude-refuses.json")
if (streaming) stream()
else if (existsSync(refusal)) {
  const { says, code } = JSON.parse(readFileSync(refusal, "utf8"))
  process.stdout.write(`${says}\r\n`)
  process.exitCode = code
} else tty()
