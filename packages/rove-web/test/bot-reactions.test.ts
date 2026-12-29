import { describe, expect, it } from "bun:test"
import { newestAsk, ownerReactions, withReactions } from "../src/transcript/reactions.ts"
import { EMPTY, type RawMessage, addPage, visibleEntries } from "../src/transcript/transcript-data.ts"

const said = (role: string, text: string): RawMessage =>
  ({ role, timestamp: "2026-12-29T10:00:00Z", blocks: [{ type: "text", text }] }) as RawMessage

function chat(messages: RawMessage[], bot = true) {
  const read = addPage(EMPTY, messages, 0)
  const transcript = bot ? withReactions(read) : read
  const landed = ownerReactions(transcript)
  return {
    shown: visibleEntries(transcript).map((entry) => entry.text),
    on: (text: string) => landed.get(transcript.entries.find((entry) => entry.text === text)?.index ?? -1),
  }
}

describe("a bot's [react] line becomes an emoji on the owner's message", () => {
  it("lands on the newest message, and a reply that is only the line shows nothing else", () => {
    const { shown, on } = chat([said("user", "lead with the conclusion"), said("assistant", "[react 👌]")])
    expect(on("lead with the conclusion")).toBe("👌")
    expect(shown).toEqual(["lead with the conclusion"])
  })

  it("keeps the words that follow the line and never shows the line", () => {
    const { shown, on } = chat([said("user", "we shipped"), said("assistant", "[react 🎉]\n\nCongratulations!")])
    expect(on("we shipped")).toBe("🎉")
    expect(shown[1]?.trim()).toBe("Congratulations!")
  })

  it("a quoted part picks an earlier message, so the newer one stays bare", () => {
    const { on } = chat([
      said("user", "yesterday's suggestion worked, thanks"),
      said("user", "read me notes.txt"),
      said("assistant", '[react ❤️ "yesterday\'s suggestion"]\nIt says: buy coffee.'),
    ])
    expect(on("yesterday's suggestion worked, thanks")).toBe("❤️")
    expect(on("read me notes.txt")).toBeUndefined()
  })

  it("a heart written without its variation selector is still the heart", () => {
    expect(chat([said("user", "thanks"), said("assistant", "[react \u2764]")]).on("thanks")).toBe("❤️")
  })

  it("an emoji outside the set, or a quote nothing matches, is dropped with its line", () => {
    const odd = chat([said("user", "hello"), said("assistant", "[react 🦄]\nHi.")])
    expect(odd.on("hello")).toBeUndefined()
    expect(odd.shown).toEqual(["hello", "Hi."])
    expect(chat([said("user", "hello"), said("assistant", '[react 👍 "no such words"]')]).on("hello")).toBeUndefined()
  })

  it("a later reaction to the same message replaces the earlier one", () => {
    const { on } = chat([
      said("user", "tests are red again"),
      said("assistant", "[react 😢]"),
      said("assistant", '[react 💪 "tests are red"]\nFixed.'),
    ])
    expect(on("tests are red again")).toBe("💪")
  })

  it("nothing lands on a check-in or on a message from another session", () => {
    const { on, shown } = chat([
      said("user", "good morning"),
      said("user", "[check-in] Nobody wrote this."),
      said("assistant", "[react 👀]\nYou have two open reviews."),
      said("user", "[ROVE PEER] from task 01ABC (reply only if needed): CI passed"),
      said("assistant", "[react 🎉]"),
    ])
    expect(on("good morning")).toBeUndefined()
    expect(shown.join("\n")).not.toContain("[react")
  })

  it("a check-in that reacts and then goes quiet still leaves nothing, its tool rows included", () => {
    const { shown } = chat([
      said("user", "good morning"),
      said("assistant", "morning"),
      said("user", "[check-in] Nobody wrote this."),
      { role: "assistant", blocks: [{ type: "tool_call", callId: "a", name: "exec", input: "ls" }] } as RawMessage,
      { role: "user", blocks: [{ type: "tool_result", callId: "a", output: "ok" }] } as RawMessage,
      said("assistant", "[react 👀]\n[quiet]"),
    ])
    expect(shown).toEqual(["good morning", "morning"])
  })

  it("only a line at the very start counts", () => {
    const { shown, on } = chat([said("user", "how do I react?"), said("assistant", "Write `[react 👌]` first.")])
    expect(on("how do I react?")).toBeUndefined()
    expect(shown[1]).toBe("Write `[react 👌]` first.")
  })

  it("words on the same line as the marker are kept", () => {
    const { shown, on } = chat([said("user", "先说结论"), said("assistant", "[react 👌] 好的")])
    expect(on("先说结论")).toBe("👌")
    expect(shown[1]).toBe("好的")
  })

  it("a marker the bot never closed shows no bracket and loses no sentence", () => {
    const { shown } = chat([said("user", "先说结论"), said("assistant", "[react 👌\n好的,以后先说结论。")])
    expect(shown[1]?.trim()).toBe("好的,以后先说结论。")
  })

  it("a link whose label begins with react stays a link", () => {
    const link = "[react docs](https://react.dev) cover this."
    expect(chat([said("user", "where?"), said("assistant", link)]).shown[1]).toBe(link)
  })

  it("a second message sent before the reply gets its answer, and the first keeps the emoji", () => {
    const { shown, on } = chat([
      said("user", "that tip worked, thanks"),
      said("assistant", "[react ❤️]"),
      said("user", "read me line two of notes.txt"),
      said("assistant", "Line two: buy coffee beans."),
    ])
    expect(on("that tip worked, thanks")).toBe("❤️")
    expect(on("read me line two of notes.txt")).toBeUndefined()
    expect(shown).toEqual(["that tip worked, thanks", "read me line two of notes.txt", "Line two: buy coffee beans."])
  })

  it("the emoji may show while the reply is still being written only on a message nothing has followed", () => {
    const asked = addPage(EMPTY, [said("assistant", "morning"), said("user", "we shipped")], 0)
    expect(newestAsk(asked)).toEqual({ index: 1, open: true })
    expect(newestAsk(addPage(asked, [said("assistant", "Congrats")], 2))).toEqual({ index: 1, open: false })
  })
})

describe("a session that is not a bot", () => {
  it("keeps a reply that begins with the same words exactly as written", () => {
    const { shown, on } = chat([said("user", "what does a bot write?"), said("assistant", "[react 👌]\nThat.")], false)
    expect(shown[1]).toBe("[react 👌]\nThat.")
    expect(on("what does a bot write?")).toBeUndefined()
  })
})
