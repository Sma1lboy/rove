import { parseRolloutRaw } from "@sma1lboy/rove-core/engine/codex-local/history-parse.ts"
import { expect, it } from "vitest"

const row = (item: unknown) =>
  JSON.stringify({
    timestamp: "2026-12-12T10:10:10Z",
    type: "event_msg",
    payload: { type: "item_completed", item },
  }) + "\n"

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
