import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { readCodexTurnFailure } from "@sma1lboy/rove-core/engine/adapters/codex-local/turn-failure.ts"
import { engineSpec } from "@sma1lboy/rove-core/engine/core/engine-spec.ts"
import { engineTitleTurnHint } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { stripStatusPrefix } from "@sma1lboy/rove-core/engine/screen/terminal-title.ts"
import { expect, it } from "vitest"

const at = "2026-12-22T10:00:00.000Z"
const line = (type: string, payload: unknown) => JSON.stringify({ timestamp: at, type, payload })

async function failureOf(...events: unknown[]) {
  const path = join(mkdtempSync(join(tmpdir(), "rove-codex-stop-")), "rollout.jsonl")
  writeFileSync(path, `${events.map((event) => line("event_msg", event)).join("\n")}\n`)
  return readCodexTurnFailure({ transcriptPath: path })
}

it("reads why Codex's last turn stopped, and nothing from an earlier one", async () => {
  const limit = {
    type: "task_complete",
    turn_id: "1",
    error: { message: "You've hit your usage limit.", codex_error_info: "usage_limit_exceeded" },
  }
  expect(await failureOf({ type: "task_started", turn_id: "1" }, limit)).toEqual({
    failure: "rate_limit",
    note: "You've hit your usage limit.",
  })
  expect(await failureOf(limit, { type: "task_started", turn_id: "2" })).toBeNull()
})

it("does not read Codex's approval title as resting", () => {
  const title = "[ ! ] Action Required | fix login"
  expect(engineTitleTurnHint("codex", title)).toBeNull()
  expect(stripStatusPrefix(title, engineSpec("codex").terminalTitle?.statusPrefixes ?? [])).toBe("fix login")
})
