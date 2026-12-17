import { expect, test } from "bun:test"
import type { GroupReply, GroupTurn } from "@sma1lboy/rove-core/bots/group.ts"
import { renderToStaticMarkup } from "react-dom/server"
import { engineErrors, judgeFailures, turnMessages } from "../src/bots/bot-group-messages.ts"
import { JudgeNote } from "../src/bots/bot-group-turn.tsx"

const bot = (id: string) => ({ id, taskId: `T-${id}`, name: id[0]?.toUpperCase() + id.slice(1), handle: id })
const [scout, writer, desk] = [bot("scout"), bot("writer"), bot("desk")]
const judged = (member: ReturnType<typeof bot>, fault?: GroupReply["fault"]): GroupReply => ({
  member,
  state: "failed",
  stage: "judge",
  ...(fault && { fault }),
})
const turn = (replies: GroupReply[], extra: Partial<GroupTurn> = {}): GroupTurn => ({
  seq: 3,
  text: "这个怎么修",
  replies,
  ended: "quiet",
  ...extra,
})
const note = (t: GroupTurn) => renderToStaticMarkup(<JudgeNote turn={t} />)

test("when every judgment fails, one line per cause names its bots", () => {
  const all = turn([judged(scout, "auth"), judged(writer, "auth"), judged(desk, "timeout")])
  const html = note(all)
  expect(html).toContain('data-judge-fault="auth" data-judge-names="scout writer"')
  expect(html).toContain('data-judge-fault="timeout" data-judge-names="desk"')
  expect(html).toContain("Scout, Writer")
  expect(turnMessages(all).filter((m) => m.who)).toEqual([])
  expect(note(turn([judged(scout)]))).toContain('data-judge-fault="engine"')
})

test("no line when bots just decided to stay quiet, when someone replied, or while the turn is still running", () => {
  const silent = (member: ReturnType<typeof bot>): GroupReply => ({ member, state: "silent", why: "nothing-new" })
  expect(note(turn([silent(scout), silent(writer)]))).toBe("")
  expect(judgeFailures(turn([judged(scout, "auth"), silent(writer)])).size).toBe(0)
  expect(judgeFailures(turn([judged(scout, "auth"), { member: writer, state: "done", text: "hi" }])).size).toBe(0)
  expect(judgeFailures(turn([judged(scout, "auth"), { member: writer, state: "pending", stage: "judge" }]))).toEqual(
    new Map(),
  )
  expect(
    judgeFailures(
      turn([
        { member: scout, state: "failed", fault: "auth" },
        { member: writer, state: "stopped" },
      ]),
    ).size,
  ).toBe(0)
})

test("in a mixed turn the failed member is told apart in Members by its cause, not in the chat", () => {
  const mixed = turn([judged(scout, "auth"), { member: writer, state: "silent", why: "nothing-new" }])
  expect([...engineErrors(mixed)]).toEqual([["T-scout", "auth"]])
  expect(turnMessages(mixed).filter((m) => m.who)).toEqual([])
  const named = turn([{ member: desk, state: "failed", fault: "auth" }], { text: "@desk hi" })
  expect(turnMessages(named).find((m) => m.who)?.fault).toBe("auth")
})
