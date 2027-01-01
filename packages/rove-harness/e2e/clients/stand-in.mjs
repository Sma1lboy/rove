import { randomUUID } from "node:crypto"
import { appendFileSync, mkdirSync, realpathSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
const args = process.argv.slice(2)
if (process.env.HOME) appendFileSync(join(process.env.HOME, "stand-in-args.txt"), `${JSON.stringify(args)}\n`)
if (args.includes("-p") || args.includes("--print")) process.exit(0)
if (args.includes("--version")) {
  console.log("2.1.0 (Claude Code)")
  process.exit(0)
}
const pick = (flag) => (args.indexOf(flag) >= 0 ? args[args.indexOf(flag) + 1] : undefined)
const session = pick("--session-id") ?? pick("--resume") ?? randomUUID()
const cwd = realpathSync(process.cwd())
const dir = join(process.env.HOME || homedir(), ".claude", "projects", cwd.replace(/[^a-zA-Z0-9]/g, "-"))
let last = null
const write = (role, content) => {
  mkdirSync(dir, { recursive: true })
  const uuid = randomUUID()
  const message = role === "user" ? { role, content } : { id: `msg_${uuid}`, type: "message", role, model: "claude-opus-5-6", content: [{ type: "text", text: content }], stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 } }
  appendFileSync(join(dir, `${session}.jsonl`), `${JSON.stringify({ type: role, uuid, parentUuid: last, sessionId: session, cwd, timestamp: new Date().toISOString(), message })}\n`)
  last = uuid
}
const rule = "─".repeat(40)
const box = `${rule}\r\n❯ \r\n${rule}\x1b[1A\r\x1b[2C`
process.stdout.write(`A stand-in for Claude Code.\r\n\x1b[?2004h${box}`)
if (process.stdin.isTTY) process.stdin.setRawMode(true)
let line = ""
const answer = (said) => {
  write("user", said)
  const reply = `Stand-in heard: ${said}`
  setTimeout(() => {
    write("assistant", reply)
    process.stdout.write(`\x1b[1B\r\n${reply}\r\n${box}`)
  }, 300)
}
const opening = args.length > 0 && !args.at(-1).startsWith("-") && !(args.at(-2) ?? "").startsWith("--") ? args.at(-1) : null
if (opening) answer(opening)
process.stdin.on("data", (chunk) => {
  const text = chunk.toString("utf8").replace(/\x1b\[20[01]~/g, "").replace(/\x1b(\[[0-9;?]*[ -/]*[@-~]|[^[])/g, "")
  for (const ch of text) {
    if (ch === "\r") {
      const said = line.trim()
      line = ""
      if (!said) continue
      answer(said)
    } else if (ch === "\x03") process.exit(0)
    else if (ch === "\x7f") line = line.slice(0, -1)
    else if (ch >= " " || ch === "\n") {
      line += ch
      process.stdout.write(ch)
    }
  }
})
