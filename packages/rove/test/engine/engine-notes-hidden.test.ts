import { wrapHandoff } from "@sma1lboy/rove-core/bots/chat-handoff.ts"
import { pointAt } from "@sma1lboy/rove-core/engine/history/conversation-cut.ts"
import { matchMessages } from "@sma1lboy/rove-core/engine/history/session-search.ts"
import { handoffContext } from "@sma1lboy/rove-core/engine/session/session-handoff.ts"
import { deriveTitleFromPrompt } from "@sma1lboy/rove-core/orchestrator/title.ts"
import { formatGateAnswer } from "@sma1lboy/rove-daemon/daemon/stores/gate-handoff.ts"
import { expect, it } from "vitest"

const skipped = formatGateAnswer({ id: "g-3", question: "Tea or coffee?", skipped: true } as never)
const news = wrapHandoff("0a5bc960-dca3-4d96-84e0-e3ec2e01d199", "the boat is called Heron", "")
const user = (text: string) =>
  ({
    role: "user",
    blocks: [{ type: "text", text }],
    timestamp: "2026-01-01T00:00:00Z",
    sessionId: "s",
    ref: "r",
  }) as const

it.each([
  ["a skipped question", `${skipped}\n\nbook the hall`],
  ["what changed in the bot's memory", `${news}book the hall`],
  ["both", `${news}${skipped}\n\nbook the hall`],
])("%s is for the engine: search, a name, a rewind and a hand-over see only what the user wrote", (_, text) => {
  const message = user(text)
  for (const word of ["coffee", "Heron", "ROVE GATE"]) expect(matchMessages([message], word, 5)).toEqual([])
  expect(matchMessages([message], "hall", 5)).toHaveLength(1)
  expect(deriveTitleFromPrompt(text)).toBe("book the hall")
  expect(pointAt([message], "r", null)?.prompt).toBe("book the hall")
  expect(handoffContext([message]).lastUserRequest).toBe("book the hall")
})

it("words that only mention such a note stay", () => {
  expect(deriveTitleFromPrompt("what does [ROVE GATE g-3 skipped] mean")).toBe("what does [ROVE GATE g-3 skipped] mean")
})
