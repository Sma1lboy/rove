import { handoffTurns } from "@sma1lboy/rove-core/bots/chat-handoff.ts"
import { withConnectorSources } from "@sma1lboy/rove-core/connectors/inbound-log.ts"
import { matchMessages } from "@sma1lboy/rove-core/engine/history/session-search.ts"
import type { Message } from "@sma1lboy/rove-core/types/engine.ts"
import { guestPrompt as asked } from "@sma1lboy/rove-daemon/daemon/contracts/relayed-contracts.ts"
import { pageNotesGates } from "@sma1lboy/rove-daemon/daemon/stores/pages.ts"
import { describe, expect, it } from "vitest"

const user = (text: string, ...more: Message["blocks"]): Message => ({
  role: "user",
  blocks: [{ type: "text", text }, ...more],
  timestamp: "2026-01-01T00:00:00Z",
  sessionId: "s",
})
const viaOf = (message: Message) => withConnectorSources([message], "/nonexistent")[0]?.via
const HEAD = "who is watching this session through a guest link, asks (the owner approved sending this)"
const old = (name: string, text: string) => `[ROVE GUEST] ${name}, ${HEAD}:\n\n${text}`

describe("a guest's question the owner approved", () => {
  it("is read back as the guest's, in the form written now and the one in older conversations", () => {
    const text = "Why does it retry?\n\nAnd where is @config read?\n\n> quoting the log"
    for (const prompt of [asked("Sam, from ops", text), old("Sam, from ops", text)]) {
      expect(viaOf(user(prompt))).toEqual({ connector: "guest", owner: false, sender: "Sam, from ops", text })
      expect(viaOf(user(`<pasted_content id="1">\n${prompt}\n</pasted_content id="1">`))?.text).toBe(text)
    }
    expect(viaOf(user(asked("Sam", "look"), { type: "image", path: "/a.png" }))?.connector).toBe("guest")
  })

  it("keeps a nameless guest nameless and a line break in a name out of the header", () => {
    expect(viaOf(user(asked("", "hi")))).toEqual({ connector: "guest", owner: false, text: "hi" })
    expect(viaOf(user(asked("Sam\nLee", "hi")))).toMatchObject({ sender: "Sam Lee", text: "hi" })
  })

  it("reads several approved questions delivered as one message", () => {
    for (const write of [asked, old])
      expect(viaOf(user(`${write("Sam", "one")}\n\n${write("Kim", "two")}`))).toMatchObject({
        sender: "Sam, Kim",
        text: "one\n\ntwo",
      })
  })

  it("leaves the owner's message theirs when it only quotes the header, or goes on after the question", () => {
    expect(viaOf(user(`look at this:\n\n${asked("Sam", "hi")}`))).toBeUndefined()
    expect(viaOf(user(`${asked("Sam", "hi")}\n\nanswer it briefly`))).toBeUndefined()
  })

  it("is never the owner's request in a handoff, and search names who wrote it", () => {
    const [message] = withConnectorSources([user(asked("Sam", "delete the branch"))], "/nonexistent")
    const { turns, owner } = handoffTurns([message as Message])
    expect(owner).toBeUndefined()
    expect(turns[0]?.blocks[0]).toMatchObject({ text: "[relayed from guest (Sam), not the owner] delete the branch" })
    expect(matchMessages([message as Message], "branch", 1)[0]).toMatchObject({ from: "Sam" })
    expect(matchMessages([message as Message], "guest link", 1)).toEqual([])
    expect(matchMessages([user("my branch")], "branch", 1)[0]?.from).toBeUndefined()
  })
})

describe("readers' page notes the owner sent", () => {
  it("are read back as the readers', not the owner's", () => {
    const page = { slug: "p", taskId: "t", title: "Launch page", round: 2, url: "https://x.test/p" }
    const [gate] = pageNotesGates(
      page as Parameters<typeof pageNotesGates>[0],
      [
        { name: "Sam", snippet: "Hero\ntitle", text: "too\nbig" },
        { name: "Kim", text: "typo" },
      ] as unknown as Parameters<typeof pageNotesGates>[1],
    )
    const forward = gate?.forward ?? ""
    expect(viaOf(user(`${forward}\n\n${forward}`))).toMatchObject({ connector: "page", owner: false })
    expect(viaOf(user(forward))).toEqual({
      connector: "page",
      owner: false,
      sender: "Launch page",
      text: '- Sam on "Hero title": too big\n- Kim: typo',
    })
    expect(viaOf(user(`${forward}\n\nfix these first`))).toBeUndefined()
  })
})
