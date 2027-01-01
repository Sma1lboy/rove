import { randomUUID } from "node:crypto"
import { appendFileSync, mkdirSync, realpathSync } from "node:fs"
import { join } from "node:path"
import { createInterface } from "node:readline"
const args = process.argv.slice(2),
  pick = (f) =>
    args.includes(f) ? args[args.indexOf(f) + 1] : args.find((x) => x.startsWith(`${f}=`))?.slice(f.length + 1)
if (args.includes("--version")) {
  console.log("2.1.358 (Claude Code)")
  process.exit(0)
}
if (!args.includes("--input-format")) await import(process.env.AWAY_CLAUDE)
else {
  const session = pick("--session-id") ?? pick("--resume") ?? randomUUID(),
    model = "claude-sonnet-5-5"
  const cwd = realpathSync(process.cwd()),
    dir = join(process.env.HOME, ".claude", "projects", cwd.replace(/[^a-zA-Z0-9]/g, "-"))
  const out = (o) =>
    process.stdout.write(
      `${JSON.stringify({ session_id: session, parent_tool_use_id: null, uuid: randomUUID(), ...o })}\n`,
    )
  const save = (role, message) => {
    mkdirSync(dir, { recursive: true })
    appendFileSync(
      join(dir, `${session}.jsonl`),
      `${JSON.stringify({ type: role, uuid: randomUUID(), sessionId: session, cwd, timestamp: new Date().toISOString(), message })}\n`,
    )
  }
  const REPLY =
    'I traced the refund path end to end. The handler reads the clock **twice**, so a slow machine can cross the five-minute limit between the two reads.\n\n```ts\nconst now = clock.now()\nif (now - event.sentAt > TOLERANCE_MS) return reject("stale")\nawait refunds.apply(event)\n```\n\n| run | result | drift |\n|---|---|---|\n| 7 | failed | 1 ms |\n| 16 | failed | 2 ms |\n\n- pass `now` down instead of reading it again\n- keep the comparison strict, 和注释里写的一致\n\n'
  let started = false,
    stop = null
  createInterface({ input: process.stdin }).on("line", (raw) => {
    let m
    try {
      m = JSON.parse(raw)
    } catch {
      return
    }
    if (m.type === "control_request") {
      const sub = m.request?.subtype
      out({
        type: "control_response",
        response: {
          subtype: "success",
          request_id: m.request_id,
          response:
            sub === "initialize"
              ? { commands: [], models: [], account: {}, output_style: "default", available_output_styles: ["default"] }
              : {},
        },
      })
      if (sub === "interrupt") stop?.()
      return
    }
    if (m.type !== "user") return
    if (!started) {
      started = true
      out({
        type: "system",
        subtype: "init",
        cwd,
        model,
        tools: [],
        mcp_servers: [],
        slash_commands: [],
        permissionMode: "default",
        apiKeySource: "none",
        output_style: "default",
      })
    }
    const said = m.message?.content,
      text = typeof said === "string" ? said : (said ?? []).map((p) => p.text ?? "").join("")
    save("user", { role: "user", content: text })
    const secs = +(/(\d+)\s*s\b/.exec(text)?.[1] ?? 6),
      all = REPLY.repeat(Math.ceil((secs * 240) / REPLY.length)).slice(0, secs * 240),
      id = `msg_${randomUUID()}`
    const ev = (event) => out({ type: "stream_event", event })
    ev({
      type: "message_start",
      message: {
        id,
        type: "message",
        role: "assistant",
        model,
        content: [],
        usage: { input_tokens: 1, output_tokens: 1 },
      },
    })
    ev({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } })
    let n = 0
    const end = () => {
      clearInterval(t)
      stop = null
      ev({ type: "content_block_stop", index: 0 })
      ev({ type: "message_stop" })
      const message = {
        id,
        type: "message",
        role: "assistant",
        model,
        content: [{ type: "text", text: all.slice(0, n) }],
        stop_reason: "end_turn",
        usage: { input_tokens: 1, output_tokens: 1 },
      }
      save("assistant", message)
      out({ type: "assistant", message })
      out({
        type: "result",
        subtype: "success",
        is_error: false,
        duration_ms: 1,
        duration_api_ms: 1,
        num_turns: 1,
        result: all.slice(0, n),
        total_cost_usd: 0,
        usage: { input_tokens: 1, output_tokens: 1 },
      })
    }
    const t = setInterval(() => {
      ev({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: all.slice(n, n + 12) } })
      n += 12
      if (n >= all.length) end()
    }, 50)
    stop = end
  })
}
