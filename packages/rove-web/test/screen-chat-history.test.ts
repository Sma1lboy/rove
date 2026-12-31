import { describe, expect, test } from "bun:test"
import type { ScreenBlock } from "@sma1lboy/rove-core/types/screen-chat.ts"
import { liveTail, withoutSending } from "../src/transcript/live/live-tail.ts"
import { blockNotice, noteDetails } from "../src/transcript/screen-chat.ts"
import type { Entry } from "../src/transcript/transcript-data.ts"

describe("what a folded line stands for", () => {
  const entry = (index: number, role: Entry["role"], text: string, tools: string[] = []): Entry => ({
    index,
    role,
    at: "",
    text,
    tools: tools.map((name) => ({ callId: name, name, summary: "" })),
  })
  const said = (text: string): ScreenBlock => ({ kind: "text", parts: [{ kind: "para", inline: [{ text }] }] })
  const note = (text: string): ScreenBlock => ({ kind: "note", text })
  const open: ScreenBlock = { kind: "tool", name: "Update", arg: "a.ts", state: "ok", result: [], diff: [] }

  test("the calls and thoughts history holds between the messages around it, in order and past the calls shown open", () => {
    const history = [
      entry(1, "user", "please fix the greeting"),
      entry(3, "assistant", "", ["Read", "Grep"]),
      entry(4, "assistant", "I will change the greeting now."),
      entry(5, "assistant", "", ["Bash-1"]),
      entry(6, "assistant", "", ["Update"]),
      entry(7, "assistant", "", ["Bash-2", "Bash-3"]),
      entry(8, "assistant", "Everything is done and checked."),
    ]
    const thoughts = new Map([[2, { text: "look first" }]])
    const blocks = [
      { kind: "user", parts: [{ kind: "para", inline: [{ text: "please fix the greeting" }] }] } as ScreenBlock,
      note("Thought for 2s, read 1 file, searched for 1 pattern"),
      said("I will change the greeting now."),
      note("Ran 1 shell command"),
      open,
      note("Ran 2 shell commands"),
      said("Everything is done and checked."),
    ]
    const names = (at: number) =>
      noteDetails(history, thoughts, blocks)
        .get(at)
        ?.tools.map((tool) => tool.name)
    expect(names(1)).toEqual(["Read", "Grep"])
    expect(noteDetails(history, thoughts, blocks).get(1)?.thoughts).toEqual(["look first"])
    expect(names(3)).toEqual(["Bash-1"])
    expect(names(5)).toEqual(["Bash-2", "Bash-3"])
    const running = (arg: string): ScreenBlock => ({
      kind: "tool",
      name: "",
      arg,
      state: "running",
      result: [],
      diff: [],
    })
    blocks[1] = running("Thinking for 1s, reading 1 file, searching for 1 pattern…(ctrl+o to expand")
    blocks[5] = running("Running 2 shell commands…")
    expect(names(1)).toEqual(["Read", "Grep"])
    expect(noteDetails(history, thoughts, blocks).get(1)?.thoughts).toEqual(["look first"])
    expect(names(5)).toEqual(["Bash-2", "Bash-3"])
  })
})

describe("where the screen takes over from history", () => {
  const entry = (index: number, role: Entry["role"], text: string): Entry => ({ index, role, at: "", text, tools: [] })
  const said = (text: string, partial?: true): ScreenBlock => ({
    kind: "text",
    parts: [{ kind: "para", inline: [{ text }] }],
    ...(partial ? { partial } : {}),
  })
  const running: ScreenBlock = { kind: "tool", name: "", arg: "Running tests", state: "running", result: [], diff: [] }
  const history = [
    entry(4, "user", "fix the greeting"),
    entry(5, "assistant", "I'll read `greet.py` and **then** change it."),
  ]

  test("a message already in history is drawn once, from the screen", () => {
    const blocks = [said("cut off above", true), said("I'll read greet.py and then change it."), running]
    expect(liveTail(history, blocks)).toEqual({ from: 5, blocks: blocks.slice(1) })
  })

  test("a message of a few words is still matched, so a short prompt is not drawn twice", () => {
    const sent: ScreenBlock = { kind: "user", parts: [{ kind: "para", inline: [{ text: "顺便做了呗" }] }] }
    const blocks = [said("cut off above", true), sent, said("三件一起做:桌面 Chat 列加输入框。"), running]
    const after = [
      ...history,
      entry(6, "user", "顺便做了呗"),
      entry(7, "assistant", "三件一起做:桌面 Chat 列加输入框。"),
    ]
    expect(liveTail(after, blocks)).toEqual({ from: 6, blocks: blocks.slice(1) })
  })

  test("a message another session sent is matched with its folded row, so it is not drawn again as typed text", () => {
    const text = (...parts: string[]): ScreenBlock => ({
      kind: "user",
      parts: parts.map((part) => ({ kind: "para", inline: [{ text: part }] })),
    })
    const sent = text(
      "[ROVE PEER] from task 01AB (reply only if needed: rove api send)",
      "Fix the greeting, then test.",
    )
    const notice = { kind: "peer", rove: "peer", summary: "", details: "Fix the **greeting**, then test." } as const
    const peer: Entry = { ...entry(6, "system", ""), notice }
    expect(liveTail([...history, peer], [sent, running])).toEqual({ from: 6, blocks: [sent, running] })
    expect(blockNotice(sent)?.details).toBe("Fix the greeting, then test.")
    expect(blockNotice(text("fix the greeting"))).toBeNull()
  })

  test("a reply that opens with a few letters is matched by what follows them", () => {
    const heading: ScreenBlock = {
      kind: "text",
      parts: [
        { kind: "para", inline: [{ text: "结论" }] },
        { kind: "item", marker: "1.", depth: 0, inline: [{ text: "桌面和手机都已经改好了" }] },
      ],
    }
    const quote: ScreenBlock = {
      kind: "text",
      parts: [
        { kind: "quote", inline: [{ text: "ok?" }] },
        { kind: "para", inline: [{ text: "Yes, both pages are done and checked." }] },
      ],
    }
    const after = [
      ...history,
      entry(6, "assistant", "## 结论\n\n1. 桌面和手机都已经改好了"),
      entry(7, "assistant", "> ok?\n\nYes, both pages are done and checked."),
    ]
    expect(liveTail(after, [heading, running])).toEqual({ from: 6, blocks: [heading, running] })
    expect(liveTail(after, [quote, running])).toEqual({ from: 7, blocks: [quote, running] })
  })

  const asked = (text: string): ScreenBlock => ({ kind: "user", parts: [{ kind: "para", inline: [{ text }] }] })

  test("after a send the turn before stays as it is, although its messages are still on the screen", () => {
    const before = [asked("fix the greeting"), said("I'll read greet.py and then change it.")]
    const next = asked("now the tests")
    expect(liveTail(history, [...before, next])).toEqual({ from: null, blocks: [next] })
    const kept = [...history, entry(6, "user", "now the tests")]
    expect(liveTail(kept, [...before, next, running])).toEqual({ from: 6, blocks: [next, running] })
  })

  test("the same message sent again is a turn of its own", () => {
    const again = [asked("fix the greeting"), said("I'll read greet.py and then change it."), asked("fix the greeting")]
    expect(liveTail(history, again)).toEqual({ from: null, blocks: [again[2]] })
    const kept = [...history, entry(6, "user", "fix the greeting")]
    expect(liveTail(kept, [...again, running])).toEqual({ from: 6, blocks: [again[2], running] })
  })

  test("a sent message stands once while it is on its way, and in its own words once it is saved", () => {
    const words = "read one-two-three-four-five and say what it holds"
    const wrapped = asked("read one-two- three-four-five and say what it holds")
    const tail = liveTail(history, [wrapped, running])
    expect(withoutSending(tail, [words])).toEqual({ from: null, blocks: [running], underSent: true })
    expect(withoutSending(tail, ["something else"])).toEqual(tail)
    expect(liveTail([...history, entry(6, "user", words)], [wrapped, running])).toEqual({
      from: 6,
      blocks: [asked(words), running],
    })
  })

  test("a finished turn is never drawn from the screen again, whatever the engine does next", () => {
    const over = [asked("fix the greeting"), said("I'll read greet.py and then change it.")]
    const step: ScreenBlock = { ...running, state: "ok" }
    expect(liveTail(history, over, false, 5)).toEqual({ from: null, blocks: [] })
    expect(liveTail(history, [...over, step], false, 5)).toEqual({ from: null, blocks: [] })
    expect(liveTail(history, [over[0] as ScreenBlock, step], false, 4)).toEqual({
      from: null,
      blocks: [asked("fix the greeting"), step],
    })
    expect(liveTail(history, [...over, step, running], false, 5)).toEqual({ from: null, blocks: [running] })
    const again = asked("fix the greeting")
    expect(liveTail(history, [again, said("It is fixed already.")], false, 5)).toEqual({
      from: null,
      blocks: [again, said("It is fixed already.")],
    })
  })

  test("a message of several lines keeps them", () => {
    const text = "first `one`\nthen two\nand three"
    const oneLine = asked("first `one` then two and three")
    const kept = liveTail([...history, entry(6, "user", text)], [oneLine, running], false, 5)
    expect(kept.from).toBe(6)
    expect(kept.blocks[0]).toMatchObject({
      parts: [
        { inline: [{ text: "first `one`" }] },
        { inline: [{ text: "then two" }] },
        { inline: [{ text: "and three" }] },
      ],
    })
  })

  test("a reply history has not got yet is added after it", () => {
    const blocks = [said("Now running the tests to check the change."), running]
    expect(liveTail(history, blocks)).toEqual({ from: null, blocks })
  })

  test("a Codex reply that opens like an earlier one is shown while it is written, and hidden once this turn has it", () => {
    const opening = "I'll read greet.py and then change it."
    const asked = [...history, entry(6, "user", "now the tests")]
    expect(liveTail(asked, [said(opening)], true)).toEqual({ from: null, blocks: [said(opening)] })
    const kept = [...asked, entry(7, "assistant", opening)]
    expect(liveTail(kept, [said(opening)], true)).toEqual({ from: null, blocks: [] })
  })

  test("a screen of calls with no whole message adds only the call still running", () => {
    const done: ScreenBlock = { ...running, state: "ok" }
    expect(liveTail(history, [said("cut off above", true), done, running])).toEqual({ from: null, blocks: [running] })
    expect(liveTail(history, [said("cut off above", true), done])).toEqual({ from: null, blocks: [] })
  })
})
