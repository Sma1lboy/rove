import {
  keepReactions,
  landReactions,
  messageTag,
  newMessageId,
  reactionGate,
  reactsOnly,
  readReactions,
  tagMessage,
  withoutTag,
} from "@sma1lboy/rove-core/cards/react.ts"
import { describe, expect, it } from "vitest"

const SAMPLES: readonly [source: string, shown: string, emoji: string][] = [
  ["[react 👌 k3f]", "", "👌>k3f"],
  ["[react 👌 k3f]\n\nDone.", "Done.", "👌>k3f"],
  ["\n\n[react 👌 k3f]\nDone.", "Done.", "👌>k3f"],
  ["[react 👌 k3f] Done.", "Done.", "👌>k3f"],
  ["[react 👌 k3f] [react 🎉 a2b]\nDone.", "Done.", "👌>k3f 🎉>a2b"],
  ["[react 👌 k3f]\n[react 🎉 a2b]\nDone.", "Done.", "👌>k3f 🎉>a2b"],
  ["Done.\n[react 👌 k3f]", "Done.\n", "👌>k3f"],
  ["Done.\n\n[react 👌 k3f]\n\nMore.", "Done.\n\n\nMore.", "👌>k3f"],
  ["One.\n  [react 👌 k3f]\nTwo.\n[react none a2b]", "One.\nTwo.\n", "👌>k3f >a2b"],
  ['[react 👌 "k3f"]\nHi', "Hi", "👌>k3f"],
  ["[react 👌 id=K3F]\nHi", "Hi", "👌>k3f"],
  ["[react 👌]\nHi", "Hi", "👌"],
  ['[react 😂 "final v2"]\nHi', "Hi", "😂~final v2"],
  ["[react 🦄 k3f]\nHi", "Hi", ""],
  ["[react 👌 the wrong words]\nHi", "Hi", ""],
  ["[react 👌 k3f\nHi", "Hi", ""],
  ["[react 👌 k3f", "", ""],
  ["Yes.\n[react 👌 k3f\nHi", "Yes.\nHi", ""],
  ['<rove-message id="k3f"/>\nHi', "Hi", ""],
  ['Hi\n<rove-message id="k3f"/> there', "Hi\nthere", ""],
  ["[react docs](https://react.dev) cover this.", "[react docs](https://react.dev) cover this.", ""],
  ["See:\n[react docs](https://react.dev)", "See:\n[react docs](https://react.dev)", ""],
  ["See:\n[react docs] is a label.", "See:\n[react docs] is a label.", ""],
  ["Write `[react 👌]` first.", "Write `[react 👌]` first.", ""],
  ["```\n[react 👌 k3f]\n```\nHi", "```\n[react 👌 k3f]\n```\nHi", ""],
  ["[rea", "[rea", ""],
  ["a\n<rov", "a\n<rov", ""],
  ["\n\n51", "\n\n51", ""],
  ["plain\n\n- one\n- two\n", "plain\n\n- one\n- two\n", ""],
]
const named = (reacts: ReturnType<typeof readReactions>["reacts"]): string =>
  reacts.map((r) => r.emoji + (r.to ? `>${r.to}` : r.quote ? `~${r.quote}` : "")).join(" ")

function stream(pieces: readonly string[]) {
  const gate = reactionGate()
  const seen: string[] = []
  let shown = ""
  for (const piece of pieces) {
    shown += gate.push(piece)
    seen.push(shown)
  }
  return { all: shown + gate.end(), seen }
}

describe("a bot's [react] line and the message id in it", () => {
  it.each(SAMPLES)("%j", (source, shown, emoji) => {
    const read = readReactions(source)
    expect([read.text, named(read.reacts)]).toEqual([shown, emoji])
    const chars = [...source]
    const cuts = [chars, ...chars.map((_, i) => [chars.slice(0, i).join(""), chars.slice(i).join("")])]
    for (const pieces of cuts) {
      const { all, seen } = stream(pieces)
      expect(all).toBe(shown)
      for (const part of seen) expect(shown.startsWith(part)).toBe(true)
    }
  })

  it("ends one reply and starts the next with nothing left over", () => {
    const gate = reactionGate()
    expect(gate.push("[react 👌 k3f]")).toBe("")
    expect(named(gate.reacts())).toBe("👌>k3f")
    expect([gate.end(), gate.reacts()]).toEqual(["", []])
    expect(gate.push("Hello")).toBe("Hello")
  })

  it("knows a reply that is only an emoji, and carries it over a longer answer", () => {
    expect([reactsOnly("[react 👌 k3f]"), reactsOnly("[react 👌 k3f]\nHi"), reactsOnly("Hi")]).toEqual([
      true,
      false,
      false,
    ])
    expect(named(readReactions(keepReactions("Hi\n[react 👌 k3f]", "Done.")).reacts)).toBe("👌>k3f")
  })
})

describe("the id a message carries", () => {
  it("comes off exactly, whatever the message begins with", () => {
    for (const text of ["hi", "\n  hi", "", '<rove-handoff id="x">']) {
      const id = newMessageId()
      const sent = tagMessage(id, text)
      expect([messageTag(sent), withoutTag(sent)]).toEqual([id, text])
    }
    expect(messageTag("hi k3f")).toBeUndefined()
  })
})

describe("the message an emoji lands on", () => {
  const ask = (index: number, tag?: string, asks: "owner" | "other" = "owner") => ({
    index,
    asks,
    tag,
    text: `m${index}`,
  })
  const say = (index: number, source: string) => {
    const read = readReactions(source)
    return { index, reacts: read.reacts, said: read.text.trim() !== "" }
  }
  const on = (...entries: Parameters<typeof landReactions>[0]) => [...landReactions(entries)]

  it("is the one with that id, however many came after", () => {
    expect(on(ask(0, "a2a"), ask(1, "b3b"), ask(2, "c4c"), say(3, "[react 🎉 b3b]"))).toEqual([[1, "🎉"]])
  })

  it("is none for an id nobody has, and never a guess", () => {
    expect(on(ask(0, "a2a"), say(1, "[react 🎉 z9z]"))).toEqual([])
  })

  it("is the one that started the answer when no id is given", () => {
    expect(on(ask(0, "a2a"), ask(1, "b3b"), say(2, "[react 🎉]"))).toEqual([[0, "🎉"]])
    expect(on(ask(0, "a2a"), say(1, "Yes."), ask(2, "b3b"), say(3, "[react 🎉]"))).toEqual([[2, "🎉"]])
    expect(on(ask(0, "a2a"), say(1, "Yes."), ask(2, undefined, "other"), say(3, "[react 🎉]"))).toEqual([])
  })

  it("is still the newest one in a chat from before ids", () => {
    expect(on(ask(0), ask(1), say(2, "[react 🎉]"))).toEqual([[1, "🎉"]])
  })

  it("keeps the last emoji given, and [react none] takes it back", () => {
    const first = [ask(0, "a2a"), say(1, "[react 🎉 a2a]")]
    expect(on(...first, say(2, "[react 👌 a2a]"))).toEqual([[0, "👌"]])
    expect(on(...first, say(2, "[react none a2a]"))).toEqual([])
  })
})
