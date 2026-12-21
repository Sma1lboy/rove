import { readFileSync } from "node:fs"
import { dirname } from "node:path"
import { readTaskOutput } from "@sma1lboy/rove-api/cli/api/tabs/read-output.ts"
import { parseJsonl as parseClaude } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/history.ts"
import { parseJsonl as parseCodex } from "@sma1lboy/rove-core/engine/adapters/codex-local/history-parse.ts"
import type { EngineHistoryReader } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { promptAttachmentsDir } from "@sma1lboy/rove-core/env.ts"
import type { Message } from "@sma1lboy/rove-core/types/engine.ts"
import { describe, expect, it } from "vitest"

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
const claudeImage = { type: "image", source: { type: "base64", media_type: "image/png", data: PNG } }

async function page(messages: readonly Message[]) {
  const history: EngineHistoryReader = {
    listSessionIdsForWorktree: async () => ["s"],
    transcriptPath: async () => null,
    readHistory: async () => messages,
    latestTranscriptMtimeForWorktree: async () => 0,
  }
  const out = await readTaskOutput(
    { taskId: "t1", worktree: "/wt", source: "history" },
    { history, peekTerminal: async () => null, tabHistory: () => null },
  )
  return JSON.parse(JSON.stringify(out.history?.messages)) as { blocks: Record<string, unknown>[] }[]
}

function lines(...records: unknown[]): string {
  return records.map((r) => JSON.stringify(r)).join("\n")
}

describe("read-output carries transcript images as stored files", () => {
  it("serves a Claude pasted image and a tool screenshot by path, once each", async () => {
    const raw = lines(
      { type: "user", message: { role: "user", content: [{ type: "text", text: "look" }, claudeImage] } },
      {
        type: "user",
        isMeta: true,
        message: { role: "user", content: [{ type: "text", text: "[Image: source: /tmp/gone/1.png]" }] },
      },
      {
        type: "user",
        message: { role: "user", content: [{ type: "tool_result", tool_use_id: "call-1", content: [claudeImage] }] },
      },
    )
    const [said, result] = await page(parseClaude(raw, "s"))
    const path = said?.blocks[1]?.path as string
    expect(said?.blocks).toEqual([
      { type: "text", text: "look" },
      { type: "image", path },
    ])
    expect(result?.blocks).toEqual([
      { type: "tool_result", callId: "call-1", output: [], isError: false },
      { type: "image", path, callId: "call-1" },
    ])
    expect(dirname(path)).toBe(promptAttachmentsDir())
    expect(readFileSync(path).toString("base64")).toBe(PNG)
  })

  it("serves Codex input images without the wrapper text", async () => {
    const image = { type: "input_image", image_url: `data:image/png;base64,${PNG}` }
    const raw = lines(
      {
        timestamp: "2026-12-01T00:00:00Z",
        type: "response_item",
        payload: {
          type: "message",
          role: "user",
          content: [
            { type: "input_text", text: '<image name=[Image #1] path="/tmp/a.png">' },
            image,
            { type: "input_text", text: "</image>" },
            { type: "input_text", text: "what is this [Image #1]" },
          ],
        },
      },
      {
        timestamp: "2026-12-01T00:00:01Z",
        type: "response_item",
        payload: {
          type: "function_call_output",
          call_id: "call-2",
          output: [{ type: "input_text", text: "shot" }, image],
        },
      },
    )
    const [said, result] = await page(parseCodex(raw, "s"))
    const path = said?.blocks[0]?.path as string
    expect(said?.blocks).toEqual([
      { type: "image", path },
      { type: "text", text: "what is this [Image #1]" },
    ])
    expect(result?.blocks).toEqual([
      { type: "tool_result", callId: "call-2", output: [{ type: "input_text", text: "shot" }], isError: false },
      { type: "image", path, callId: "call-2" },
    ])
  })
})
