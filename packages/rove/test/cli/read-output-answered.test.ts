import { readAnswered } from "@sma1lboy/rove-api/cli/api/tabs/read-output-final.ts"
import { readTaskOutput } from "@sma1lboy/rove-api/cli/api/tabs/read-output.ts"
import type { EngineHistoryReader } from "@sma1lboy/rove-core/engine/core/registry.ts"
import type { Message } from "@sma1lboy/rove-core/types/engine.ts"
import { expect, it } from "vitest"

it("lists what the person answered in the turn, and not a question that is open or was declined", async () => {
  const blocks = (role: Message["role"], ...list: object[]) =>
    ({ role, blocks: list, timestamp: "2026-07-27T00:00:00Z", sessionId: "s-current" }) as unknown as Message
  const ask = (callId: string, question: string) =>
    blocks("assistant", { type: "tool_call", callId, name: "AskUserQuestion", input: { questions: [{ question }] } })
  const reply = (callId: string, output: string, isError = false) =>
    blocks("user", { type: "tool_result", callId, output, isError })
  const work = Array.from({ length: 50 }, () =>
    blocks("assistant", { type: "tool_call", callId: "b", name: "Bash", input: {} }),
  )
  const prompt = blocks("user", { type: "text", text: "mark what is sold out, ask me if unsure" })
  const said = [
    ask("old", "An earlier question?"),
    reply("old", "earlier"),
    ...Array.from({ length: 50 }, () => blocks("assistant", { type: "text", text: "…" })),
    prompt,
    ask("q1", "How should it look?"),
    reply("q1", '"How should it look?"="Grey"'),
    ask("q2", "Publish it?"),
    reply("q2", "The user declined", true),
    ...work,
    ask("q3", "Anything else?"),
    blocks("assistant", { type: "text", text: "Done, it is grey." }),
  ]
  const history: EngineHistoryReader = {
    listSessionIdsForWorktree: async () => ["s-current"],
    transcriptPath: async () => null,
    readHistory: async () => said,
    latestTranscriptMtimeForWorktree: async () => 0,
  }
  const read = (cursor?: string) =>
    readTaskOutput(
      { taskId: "t1", worktree: "/wt/task-1", source: "history", cursor },
      { history, peekTerminal: async () => null, tabHistory: () => null },
    )
  const answered = await readAnswered(await read(), read)
  expect(answered).toEqual([
    { at: prompt.timestamp, questions: ["How should it look?"], answer: '"How should it look?"="Grey"' },
  ])
})
