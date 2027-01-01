import { randomUUID } from "node:crypto"
import { appendFileSync, mkdirSync, realpathSync } from "node:fs"
import { join } from "node:path"
import { createInterface } from "node:readline"

const args = process.argv.slice(2)
if (!args.includes("--input-format")) process.exit(0)
const pick = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined)
const session = pick("--session-id") ?? pick("--resume") ?? randomUUID()
const cwd = realpathSync(process.cwd())
const home = process.env.HOME ?? ""
const dir = join(home, ".claude", "projects", cwd.replace(/[^a-zA-Z0-9]/g, "-"))
const questions = [
  {
    header: "年付价格",
    question: "会员价格页的年付定多少钱？",
    multiSelect: false,
    options: [
      { label: "118 元（推荐）", description: "比按月付省 26 元，约 8.2 折" },
      { label: "99 元", description: "省 45 元，约 6.9 折" },
      { label: "128 元", description: "省 16 元，约 8.9 折" },
    ],
  },
  {
    header: "账单导入",
    question: "支付宝导出的账单要顺手支持吗？",
    multiSelect: false,
    options: [{ label: "要，一起做（推荐）", description: "合到一起之前补上" }, { label: "先不用" }],
  },
]

const out = (line) => process.stdout.write(`${JSON.stringify(line)}\n`)
const ids = () => ({ session_id: session, uuid: randomUUID() })
function save(type, content, more = {}) {
  mkdirSync(dir, { recursive: true })
  const message = type === "user" ? { role: type, content } : { id: `msg_${randomUUID()}`, type: "message", role: type, model: "claude-sonnet-5-5", content, stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 } }
  const row = { type, uuid: randomUUID(), sessionId: session, cwd, timestamp: new Date().toISOString(), message, ...more }
  appendFileSync(join(dir, `${session}.jsonl`), `${JSON.stringify(row)}\n`)
  if (type === "assistant") out({ type, message, parent_tool_use_id: null, ...ids() })
}
function end(text) {
  save("assistant", [{ type: "text", text }])
  out({ type: "result", subtype: "success", is_error: false, duration_ms: 1, duration_api_ms: 1, num_turns: 1, result: text, total_cost_usd: 0, usage: { input_tokens: 1, output_tokens: 1 }, ...ids() })
}

let started = false
let asked = ""
createInterface({ input: process.stdin }).on("line", (raw) => {
  const msg = JSON.parse(raw)
  if (msg.type === "control_request") {
    const init = msg.request?.subtype === "initialize"
    const response = init ? { commands: [], models: [], account: {}, output_style: "default", available_output_styles: ["default"] } : {}
    return out({ type: "control_response", response: { subtype: "success", request_id: msg.request_id, response } })
  }
  if (msg.type === "control_response" && asked) {
    const { message = "answered" } = msg.response?.response ?? {}
    save("user", [{ type: "tool_result", tool_use_id: asked, content: message, is_error: true }], { toolDenialKind: "permission-rule" })
    asked = ""
    return setTimeout(end, 1500, "登录那边提交好了。年付价格还等你定。")
  }
  if (msg.type !== "user") return
  if (!started) {
    started = true
    out({ type: "system", subtype: "init", cwd, model: "claude-sonnet-5-5", tools: [], mcp_servers: [], slash_commands: [], permissionMode: "default", apiKeySource: "none", output_style: "default", ...ids() })
  }
  const said = msg.message?.content
  const text = typeof said === "string" ? said : (said ?? []).map((part) => part.text ?? "").join("")
  appendFileSync(join(home, "heard.txt"), `${JSON.stringify(text)}\n`)
  save("user", text)
  if (asked) return
  if (!text.includes("两个问题")) return end("好。")
  asked = `toolu_${randomUUID()}`
  const input = { questions }
  save("assistant", [{ type: "tool_use", id: asked, name: "AskUserQuestion", input }])
  out({ type: "control_request", request_id: randomUUID(), request: { subtype: "can_use_tool", tool_name: "AskUserQuestion", input, tool_use_id: asked } })
})
