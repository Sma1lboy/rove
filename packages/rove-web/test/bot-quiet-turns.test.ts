import { describe, expect, it } from "bun:test"
import { saysQuiet } from "../src/bots/bots.ts"
import { EMPTY, type RawMessage, addPage, visibleEntries } from "../src/transcript/transcript-data.ts"

const msg = (role: string, blocks: object[], scheduled?: true): RawMessage =>
  ({ role, timestamp: "2026-12-18T10:00:00Z", blocks, ...(scheduled && { scheduled }) }) as RawMessage
const text = (role: string, said: string, scheduled?: true) => msg(role, [{ type: "text", text: said }], scheduled)
const run = (id: string) => [
  msg("assistant", [{ type: "tool_call", callId: id, name: "exec", input: "ls" }]),
  msg("user", [{ type: "tool_result", callId: id, output: "ok" }]),
]
const shown = (messages: RawMessage[]) =>
  visibleEntries(addPage(EMPTY, messages, 0)).map((e) => e.text || e.tools.map((t) => t.name).join())
const owner = [text("user", "hi"), text("assistant", "hello")]

describe("a turn the owner did not start and the bot ended quiet leaves nothing in its chat", () => {
  it("a Codex check-in that says what it is about to do before going quiet", () => {
    const narrate = text("assistant", "I’ll use the Rove skill to look for anything that needs your attention.")
    expect(
      shown([
        ...owner,
        text("user", "[check-in] Nobody wrote this."),
        narrate,
        ...run("a"),
        text("assistant", "[quiet]"),
      ]),
    ).toEqual(["hi", "hello"])
  })

  it("a turn the engine started itself, whether its first row is a reply or a notice", () => {
    const goal = [text("assistant", "Checking the training run.", true), ...run("a"), text("assistant", "[quiet]")]
    const task = [text("user", "<task-notification>\n<status>completed</status>\n</task-notification>", true)]
    expect(
      shown([...owner, ...goal, ...task, ...run("b"), text("assistant", "Nothing new."), text("assistant", "[quiet]")]),
    ).toEqual(["hi", "hello"])
  })

  it("Rove's routine and peer messages keep only their folded row", () => {
    const routine = text("user", '[ROVE ROUTINE] "digest" run #3 — when done, report\n\nRead the news.')
    const peer = (said: string) => text("user", `[ROVE PEER] from task 01X (skill)\n\n${said}`)
    expect(
      shown([
        ...owner,
        routine,
        ...run("a"),
        text("assistant", "[quiet]"),
        peer("merged"),
        text("assistant", "[quiet]"),
        peer("red again"),
        text("assistant", "PR #3700 went red, I sent it back"),
      ]),
    ).toEqual(["hi", "hello", "digest", "merged", "red again", "PR #3700 went red, I sent it back"])
  })

  it("keeps a turn the owner asked for, and one that is still running", () => {
    expect(shown([text("user", "check the repo"), ...run("a"), text("assistant", "[quiet]")])).toEqual([
      "check the repo",
      "exec",
    ])
    expect(shown([...owner, text("assistant", "Looking.", true), ...run("a")])).toEqual(["hi", "hello", "Looking."])
  })

  it("shows what a bot wrote in the same message as the quiet mark, without the mark", () => {
    expect(shown([text("user", "deploy it"), text("assistant", "done\n\n[quiet]")])).toEqual(["deploy it", "done"])
    expect(
      shown([
        ...owner,
        text("user", "[check-in] Nobody wrote this."),
        ...run("a"),
        text("assistant", "CI 红了，#3700 打回去了。\n\n[quiet]"),
      ]),
    ).toEqual(["hi", "hello", "exec", "CI 红了，#3700 打回去了。"])
  })
})

describe("saysQuiet reads the quiet mark the way bots write it", () => {
  it.each([
    ["[quiet]", true],
    ["  [quiet]  \n", true],
    ["done\n\n[quiet]", false],
    ["[quiet] but the build is red", false],
    ["nothing will arrive for me to answer with `[quiet]`.", false],
    ["按规矩回了一个“[quiet]”，界面上就看不到", false],
    ["", false],
  ])("%j → %p", (said, want) => expect(saysQuiet(said)).toBe(want))
})
