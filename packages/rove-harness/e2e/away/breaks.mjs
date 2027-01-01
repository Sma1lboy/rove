import { randomUUID } from "node:crypto"
import { appendFileSync, mkdirSync, realpathSync } from "node:fs"
import { join } from "node:path"
import { createInterface } from "node:readline"

const args = process.argv.slice(2)
if (!args.includes("--input-format")) process.exit(0)
const pick = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined)
const session = pick("--session-id") ?? pick("--resume") ?? randomUUID()
const cwd = realpathSync(process.cwd())
const dir = join(process.env.HOME ?? "", ".claude", "projects", cwd.replace(/[^a-zA-Z0-9]/g, "-"))
const model = "claude-sonnet-5-5"
const usage = { input_tokens: 1, output_tokens: 1 }
const out = (line) => process.stdout.write(`${JSON.stringify(line)}\n`)
const ids = () => ({ session_id: session, uuid: randomUUID() })
const pause = (ms) => new Promise((done) => setTimeout(done, ms))

function save(type, content) {
  mkdirSync(dir, { recursive: true })
  const message = type === "user" ? { role: type, content } : { id: `msg_${randomUUID()}`, type: "message", role: type, model, content, stop_reason: "end_turn", usage }
  const row = { type, uuid: randomUUID(), sessionId: session, cwd, timestamp: new Date().toISOString(), message }
  appendFileSync(join(dir, `${session}.jsonl`), `${JSON.stringify(row)}\n`)
  if (type === "assistant" || Array.isArray(content)) out({ type, message, parent_tool_use_id: null, ...ids() })
}
async function run(command, output, broke = false) {
  const id = `toolu_${randomUUID()}`
  save("assistant", [{ type: "tool_use", id, name: "Bash", input: { command } }])
  await pause(500)
  save("user", [{ type: "tool_result", tool_use_id: id, content: output, is_error: broke }])
  await pause(700)
}
async function turn(text) {
  if (text.includes("发布")) {
    await run("git push origin preview", "ok")
    await run("bun run deploy", "Exit code 1\nerror: not signed in", true)
  } else if (text.includes("登录")) {
    await run("cat package.json README.md CLAUDE.md", "Exit code 1\n{}\ncat: CLAUDE.md: No such file or directory", true)
    await run("bun test", "54 pass")
    save("assistant", [{ type: "text", text: "改好了，54 个测试全过。" }])
  } else if (text.includes("最后")) {
    await run("git status --short", "ok")
    await run("rg nothing-here", "Exit code 1", true)
    save("assistant", [{ type: "text", text: "没有别的地方用到它。" }])
  } else save("assistant", [{ type: "text", text: "好。" }])
  out({ type: "result", subtype: "success", is_error: false, duration_ms: 1, duration_api_ms: 1, num_turns: 1, result: "", total_cost_usd: 0, usage, ...ids() })
}

let started = false
let work = Promise.resolve()
createInterface({ input: process.stdin }).on("line", (raw) => {
  const msg = JSON.parse(raw)
  if (msg.type === "control_request") {
    const init = msg.request?.subtype === "initialize"
    const response = init ? { commands: [], models: [], account: {}, output_style: "default", available_output_styles: ["default"] } : {}
    return out({ type: "control_response", response: { subtype: "success", request_id: msg.request_id, response } })
  }
  if (msg.type !== "user") return
  if (!started) {
    started = true
    out({ type: "system", subtype: "init", cwd, model, tools: [], mcp_servers: [], slash_commands: [], permissionMode: "default", apiKeySource: "none", output_style: "default", ...ids() })
  }
  const said = msg.message?.content
  const text = typeof said === "string" ? said : (said ?? []).map((part) => part.text ?? "").join("")
  work = work.then(() => {
    save("user", text)
    return turn(text)
  })
})
