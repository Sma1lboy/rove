import { describe, expect, it } from "bun:test"
import { withoutSentFrom } from "@sma1lboy/rove-core/connectors/bot-entry.ts"
import { botPrompt } from "../src/commands.ts"

describe("a WeChat prompt echoed into the bot's terminal", () => {
  it("keeps the message and collapses the agent-only reply note to one dim line", () => {
    const shown = withoutSentFrom(botPrompt("还是在写给你？"))
    expect(shown).toBe("[WeChat] 还是在写给你？\n\x1b[2m(sent from WeChat)\x1b[0m")
  })
})
