import { appendFileSync, mkdirSync, realpathSync } from "node:fs"
import { join } from "node:path"

const args = process.argv.slice(2)
if (args.includes("-p") || args.includes("--print")) process.exit(0)
const pick = (flag) => {
  const at = args.indexOf(flag)
  return at >= 0 ? args[at + 1] : undefined
}
const session = pick("--session-id") ?? pick("--resume")
const cwd = realpathSync(process.cwd())
const dir = join(process.env.HOME ?? "", ".claude", "projects", cwd.replace(/[^a-zA-Z0-9]/g, "-"))
let n = 0

function submit(text) {
  if (!text || !session) return
  mkdirSync(dir, { recursive: true })
  const record = {
    type: "user",
    uuid: `${session}-typed-${Date.now()}-${n++}`,
    sessionId: session,
    cwd,
    timestamp: new Date().toISOString(),
    message: { role: "user", content: text },
  }
  appendFileSync(join(dir, `${session}.jsonl`), `${JSON.stringify(record)}\n`)
}

process.stdout.write("A stand-in for Claude Code.\r\n\x1b[?2004h> ")
if (process.stdin.isTTY) process.stdin.setRawMode(true)
let line = ""
let pending = ""
process.stdin.on("data", (chunk) => {
  pending += chunk.toString("utf8")
  pending = pending.replace(/\x1b\[20[01]~/g, "")
  for (;;) {
    const esc = pending.indexOf("\x1b")
    const cut = esc >= 0 ? esc : pending.length
    for (const ch of pending.slice(0, cut)) {
      if (ch === "\r" || ch === "\n") {
        process.stdout.write("\r\n")
        submit(line.trim())
        line = ""
        process.stdout.write("> ")
      } else if (ch === "\x03") process.exit(0)
      else if (ch === "\x7f") line = line.slice(0, -1)
      else if (ch >= " ") {
        line += ch
        process.stdout.write(ch)
      }
    }
    pending = pending.slice(cut)
    const seq = /^\x1b(\[[0-9;?]*[ -/]*[@-~]|[^[])/.exec(pending)
    if (!seq) break
    pending = pending.slice(seq[0].length)
  }
})
