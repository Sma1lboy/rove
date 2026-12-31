import { liftReactions } from "@sma1lboy/rove-api/cli/api/tabs/read-output-final.ts"
import { wrapHandoff } from "@sma1lboy/rove-core/bots/chat-handoff.ts"
import { BOT_CHECKIN } from "@sma1lboy/rove-core/bots/store.ts"
import { landReactions, messageTag, tagMessage, withoutTags } from "@sma1lboy/rove-core/cards/react.ts"
import { parseAntigravityTranscript } from "@sma1lboy/rove-core/engine/adapters/antigravity-local/history.ts"
import { parseJsonl as parseClaude } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/history-parse.ts"
import { parseJsonl as parseCodex } from "@sma1lboy/rove-core/engine/adapters/codex-local/history-parse.ts"
import { messageIds } from "@sma1lboy/rove-core/engine/headless/message-ids.ts"
import { matchMessages } from "@sma1lboy/rove-core/engine/history/session-search.ts"
import { deriveTitleFromPrompt } from "@sma1lboy/rove-core/orchestrator/title.ts"
import type { Message } from "@sma1lboy/rove-core/types/engine.ts"
import { describe, expect, it } from "vitest"

const at = "2026-12-30T10:00:00.000Z"
const lines = (...records: object[]) => records.map((one) => JSON.stringify(one)).join("\n")
type Turn = readonly [role: "user" | "assistant", text: string]

const ENGINES: Record<string, (turns: readonly Turn[]) => readonly Message[]> = {
  claude: (turns) =>
    parseClaude(
      lines(
        ...turns.map(([role, content], n) =>
          n === 2
            ? { type: "attachment", timestamp: at, attachment: { type: "queued_command", prompt: content } }
            : { type: role, timestamp: at, message: { role, content } },
        ),
      ),
      "s",
    ),
  codex: (turns) =>
    parseCodex(
      lines(
        ...turns.map(([role, text]) => ({
          type: "response_item",
          timestamp: at,
          payload: { type: "message", role, content: [{ type: role === "user" ? "input_text" : "output_text", text }] },
        })),
      ),
      "s",
    ),
  antigravity: (turns) =>
    parseAntigravityTranscript(
      lines(
        ...turns.map(([role, text]) =>
          role === "user"
            ? { type: "USER_INPUT", created_at: at, content: `<USER_REQUEST>\n${text}\n</USER_REQUEST>\n<META/>` }
            : { type: "PLANNER_RESPONSE", created_at: at, content: text },
        ),
      ),
      "s",
    ),
}
const texts = (messages: readonly Message[]) =>
  messages.flatMap((m) => m.blocks.flatMap((b) => (b.type === "text" ? [b.text] : [])))

describe.each(Object.keys(ENGINES))("a chat on %s", (engine) => {
  const read = ENGINES[engine] as (typeof ENGINES)[string]
  const first = wrapHandoff("0a5bc960-dca3-4d96-84e0-e3ec2e01d199", "Earlier: nothing.", "we shipped")
  const messages = read([
    ["user", tagMessage("k3f", first)],
    ["assistant", "Checking.\n[react 🎉 k3f]\nCongratulations!"],
    ["user", tagMessage("b7c", "and the port?")],
    ["assistant", "[react 👌 b7c]"],
  ])

  it("never shows a message's id, in the chat, a search, or a title", () => {
    expect(messages.map((m) => m.tag)).toEqual(["k3f", undefined, "b7c", undefined])
    const shown = liftReactions({ history: { messages } } as never) as unknown as { history: { messages: Message[] } }
    const all = texts(shown.history.messages)
    expect(all).toEqual([first, "Checking.\nCongratulations!", "and the port?"])
    for (const word of ["k3f", "b7c", "rove-message", "react"]) expect(matchMessages(messages, word, 10)).toEqual([])
    expect(matchMessages(messages, "shipped", 10)).toHaveLength(1)
    expect(deriveTitleFromPrompt(texts(messages)[0] as string)).toBe("we shipped")
  })

  it("puts each emoji on the message it names", () => {
    const { history } = liftReactions({ history: { messages } } as never) as unknown as {
      history: { messages: Message[] }
    }
    const entries = history.messages.map((m, index) => ({
      index,
      ...(m.role === "user" ? { asks: "owner" as const, tag: m.tag } : {}),
      reacts: m.reacts,
    }))
    expect([...landReactions(entries)]).toEqual([
      [0, "🎉"],
      [2, "👌"],
    ])
  })
})

describe("the id a bot's host gives a message", () => {
  const given = (ids: ReturnType<typeof messageIds>, text: string, opens = false, waiting?: string) =>
    messageTag(ids.give(text, text, opens, waiting))

  it("goes on what the owner wrote, and on nothing Rove or another session sent", () => {
    const ids = messageIds()
    expect(given(ids, "hi", true)).toMatch(/^[a-z]\d[a-z]$/)
    for (const text of ["/compact", "[ROVE PEER] from task 01A: done", "[Rove inbox mail a1] hi", `${BOT_CHECKIN}now`])
      expect(ids.give(text, text, true)).toBe(text)
  })

  it("without an id, an emoji is for the message that started the answer, not for one that came in since", () => {
    const ids = messageIds()
    const landing = () => ids.landing([{ emoji: "👌" }]).map((one) => one.to)
    const first = given(ids, "first", true)
    const second = given(ids, "second", false, "w2")
    expect(landing()).toEqual([first])
    ids.read("w2")
    expect(landing()).toEqual([first])
    const third = given(ids, "third", false, "w3")
    ids.answered()
    ids.read("w3")
    expect(landing()).toEqual([third])
    expect(ids.landing([{ emoji: "👌", to: second }]).map((one) => one.to)).toEqual([second])
  })

  it("an answer to another session gives no emoji to anyone", () => {
    const ids = messageIds()
    given(ids, "hi", true)
    ids.answered()
    given(ids, "[ROVE PEER] from task 01A: done", true)
    expect(ids.landing([{ emoji: "👌" }])).toEqual([])
  })

  it("comes out of whatever a bot passes on to another session", () => {
    expect(withoutTags(`He said:\n${tagMessage("k3f", "ship it")}`)).toBe("He said:\nship it")
  })
})
