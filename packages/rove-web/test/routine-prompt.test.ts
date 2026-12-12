import { expect, test } from "bun:test"
import type { Automation } from "@sma1lboy/rove-core/automations/automation-run-core.ts"
import type { TaskRow } from "rove-bridge/protocol"
import { BOT_ROUTINE_TAG } from "../src/bots.ts"
import type { BridgeClient } from "../src/bridge.ts"
import { PROMPT_LIMIT, promptBot, savePrompt } from "../src/routine-prompt.ts"

const task = { id: "bot", label: "Alfred", connector: "bot" } as TaskRow
const target = { kind: "existing-tab" as const, taskId: task.id, tabId: "tab-2" }
const routine: Automation = {
  id: "weekly",
  name: "Friday",
  target,
  prompt: "Review issues",
  schedule: "0 16 * * FRI",
  enabled: false,
  missedRunGraceMinutes: 60,
  createdAt: "",
  updatedAt: "",
}
function bridge(latest: Automation | null) {
  const calls: unknown[] = []
  const client = {
    async request(op: string, args?: unknown) {
      calls.push([op, args])
      if (op === "routine.list") return { automations: [{ ...routine, id: "namesake" }, ...(latest ? [latest] : [])] }
      return {}
    },
  } as unknown as BridgeClient
  return { client, calls }
}

test("editing a paused routine writes only its reviewed multiline prompt and exact id", async () => {
  const { client, calls } = bridge(routine)
  for (const draft of [routine.prompt, " \n  ", "x".repeat(PROMPT_LIMIT + 1)]) {
    expect(await savePrompt(client, routine, draft)).toBe(false)
  }
  expect(calls).toEqual([])
  const prompt = "Check CI\n  Summarize failures in 中文."
  expect(await savePrompt(client, routine, prompt)).toBe(true)
  expect(calls).toEqual([
    ["routine.list", undefined],
    ["routine.update", { id: routine.id, prompt }],
  ])
})

test("stale edits stop before any write if the routine changed, moved or disappeared", async () => {
  for (const latest of [
    null,
    { ...routine, prompt: "already changed" },
    { ...routine, target: { ...target, tabId: "tab-3" } },
    { ...routine, enabled: true },
    { ...routine, tag: BOT_ROUTINE_TAG },
  ]) {
    const { client, calls } = bridge(latest)
    expect(await savePrompt(client, routine, "Digest")).toBe(false)
    expect(calls).toEqual([["routine.list", undefined]])
  }
})

test("only a bot delivery offers prompt editing, excluding check-ins and scripts", () => {
  const standing = { ...routine, target: undefined, persistentSession: true, sessionTaskId: task.id }
  expect(promptBot(routine, [task])).toBe(task)
  expect(promptBot(standing, [task])).toBe(task)
  expect(promptBot({ ...standing, tag: BOT_ROUTINE_TAG }, [task])).toBeUndefined()
  expect(promptBot({ ...routine, script: { command: "echo", timeoutSeconds: 10 } }, [task])).toBeUndefined()
  expect(promptBot(routine, [{ ...task, id: "other" }])).toBeUndefined()
  expect(promptBot(routine, [{ ...task, connector: undefined }])).toBeUndefined()
})
