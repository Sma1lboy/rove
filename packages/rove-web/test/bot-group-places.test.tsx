import { expect, test } from "bun:test"
import { groupMembers } from "@sma1lboy/rove-core/bots/group.ts"
import { renderToStaticMarkup } from "react-dom/server"
import { turnIn, turnMessages, typing } from "../src/bots/bot-group-messages.ts"
import { Row } from "../src/bots/bot-group-turn.tsx"

const [alfred, yuzu] = groupMembers([
  { id: "alfred", taskId: "T-alfred", name: "Alfred" },
  { id: "yuzu", taskId: "T-yuzu", name: "Yuzu" },
])
if (!alfred || !yuzu) throw new Error("members")
const live = {
  seq: 5,
  text: "q",
  open: true as const,
  replies: [
    { id: 1, member: alfred, state: "pending" as const, stage: "reply" as const, typing: true as const, partial: "So" },
    { id: 2, member: yuzu, state: "done" as const, text: "Done." },
  ],
}

test("a thread reply is typing in its own thread only; a main reply is typing in the main chat only", () => {
  const threaded = { ...live, thread: "3.1" }
  expect(typing(turnIn(threaded)).map((m) => m.id)).toEqual([])
  expect(typing(turnIn(threaded, "3.1")).map((m) => m.id)).toEqual(["alfred"])
  expect(typing(turnIn(threaded, "2"))).toEqual([])
  expect(typing(turnIn(live)).map((m) => m.id)).toEqual(["alfred"])
  expect(typing(turnIn(live, "3.1"))).toEqual([])
  expect(turnIn(null, "3.1")).toBeNull()
})

test("a bot working on its reply with no words out yet counts as busy, so it can be stopped; a judge does not", () => {
  const quiet = (stage: "reply" | "judge") => ({
    ...live,
    replies: [{ id: 1, member: alfred, state: "pending" as const, stage }],
  })
  expect(typing(quiet("reply")).map((m) => m.id)).toEqual(["alfred"])
  expect(typing(quiet("judge"))).toEqual([])
})

test("only the reply being written carries its own stop, named after that bot", () => {
  const act = { reply() {}, board() {}, reveal() {}, stop() {} }
  const row = (ref: string, stop = true) => {
    const m = turnMessages(live).find((x) => x.ref === ref)
    if (!m) throw new Error(ref)
    return renderToStaticMarkup(
      <Row
        m={m}
        head
        task={() => undefined}
        locale="en"
        act={stop ? act : { ...act, stop: undefined }}
        counts={{ quoted: new Map(), threads: new Map() }}
      />,
    )
  }
  expect(row("5.1")).toContain('aria-label="Stop Alfred"')
  expect(row("5.1")).not.toContain('data-msg-action="reply"')
  expect(row("5.2")).not.toContain("data-msg-stop")
  expect(row("5")).not.toContain("data-msg-stop")
  expect(row("5.1", false)).not.toContain("data-msg-stop")
})
