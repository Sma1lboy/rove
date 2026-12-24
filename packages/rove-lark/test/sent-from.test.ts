import { describe, expect, it } from "bun:test"
import { withoutSentFrom } from "@sma1lboy/rove-core/connectors/bot-entry.ts"
import { eventPrompt } from "../src/bridge.ts"

describe("a Lark prompt echoed into the bot's terminal", () => {
  it("keeps the message and collapses the agent-only reply note", () => {
    const prompt = eventPrompt(
      { chat_type: "p2p", sender_id: "ou_1", message_id: "om_1", content: "hi" },
      "brief",
      true,
    )
    const shown = withoutSentFrom(prompt)
    expect(shown.endsWith("\n\nhi\n\x1b[2m(sent from Lark)\x1b[0m")).toBe(true)
    expect(shown).not.toContain("does not reach Lark")
  })
})
