import { parseRolloutRaw } from "@sma1lboy/rove-core/engine/adapters/codex-local/history-parse.ts"
import { expect, it } from "vitest"

const row = (item: unknown) =>
  `${JSON.stringify({
    timestamp: "2026-12-12T10:10:10Z",
    type: "event_msg",
    payload: { type: "item_completed", item },
  })}\n`

it("replays the individual command and patch inside a single script across appends", () => {
  const command = row({
    type: "CommandExecution",
    id: "exec-a",
    command: ["/bin/zsh", "-lc", "printf ok; exit 7"],
    status: "failed",
    exit_code: 7,
    aggregated_output: "ok",
  })
  const patch = row({
    type: "FileChange",
    id: "exec-b",
    status: "declined",
    changes: { "demo.txt": { type: "add", content: "hello" } },
  })
  const read = (raw: string) => parseRolloutRaw("rollout.jsonl", raw, "thread").messages.flatMap((m) => m.blocks)
  expect(read(command)).toMatchObject([
    { type: "tool_call", callId: "exec-a", input: { command: "printf ok; exit 7" } },
    { type: "tool_result", callId: "exec-a", output: "ok", isError: true },
  ])
  expect(read(command + patch).slice(2)).toMatchObject([
    { type: "tool_call", input: { file_path: "demo.txt", new_string: "hello" } },
    { type: "tool_result", isError: true, declined: true },
  ])
})

it("keeps one failed result when the response and completed item share an ID", () => {
  const response = (payload: unknown) =>
    JSON.stringify({ type: "response_item", payload, timestamp: "2026-12-12T10:10:10Z" })
  const call = response({ type: "function_call", call_id: "a", name: "exec_command" })
  const done = row({ type: "CommandExecution", id: "a", command: ["false"], exit_code: 1 })
  const raw = [call, done, response({ type: "function_call_output", call_id: "a", output: "failure" })].join("\n")
  expect(parseRolloutRaw("direct", raw, "s").messages.flatMap((m) => m.blocks)).toMatchObject([
    { type: "tool_call", callId: "a" },
    { type: "tool_result", callId: "a", isError: true },
  ])
})

it("keeps user interruptions as system events", () => {
  const raw = JSON.stringify({
    type: "event_msg",
    timestamp: "2026-12-12T00:00:00Z",
    payload: { type: "turn_aborted", reason: "interrupted" },
  })
  expect(parseRolloutRaw("stopped", raw, "s").messages).toMatchObject([
    { role: "system", blocks: [{ type: "interrupted" }] },
  ])
})

it("restores terminal errors after reload without promoting retry notices to failures", () => {
  const error = { message: "Usage limit reached", codex_error_info: "usage_limit_exceeded" }
  const raw = [
    { type: "error", ...error },
    { type: "task_complete", error },
  ]
    .map((payload) => JSON.stringify({ type: "event_msg", timestamp: "2026-12-12T00:00:00Z", payload }))
    .join("\n")
  expect(parseRolloutRaw("quota", raw, "s").messages).toMatchObject([
    { role: "system", blocks: [{ type: "text", text: error.message }] },
  ])
})
