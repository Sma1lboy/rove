import { expect, test } from "bun:test"
import type { GroupMember, GroupQueued, GroupTurn } from "@sma1lboy/rove-core/bots/group.ts"
import { type GroupSending, arrived, sendingMsgs } from "../src/bots/group-sending.ts"

const queued = (id: string, text: string, state?: "stale"): GroupQueued => ({
  id,
  members: [],
  text,
  ...(state && { state }),
})

const member: GroupMember = { id: "m1", taskId: "T1", name: "M", handle: "m" }
const turn = (seq: number, text: string, author?: GroupMember): GroupTurn => ({
  seq,
  text,
  replies: [],
  ...(author && { author }),
})

const one = (extra: Partial<GroupSending> = {}): GroupSending => ({
  key: "k1",
  id: "g1",
  text: "hello",
  at: 10,
  after: 2,
  toQueue: false,
  ...extra,
})

test("arrived matches a queued message by its queued id", () => {
  expect(arrived(one({ queued: "q1" }), null, [queued("q1", "other")])).toBe(true)
  expect(arrived(one({ queued: "q1" }), null, [queued("q2", "hello")])).toBe(false)
})

test("arrived matches a sent message when the latest turn catches its seq", () => {
  expect(arrived(one({ seq: 4 }), turn(4, "different"), [])).toBe(true)
  expect(arrived(one({ seq: 4 }), turn(3, "hello"), [])).toBe(false)
  expect(arrived(one({ seq: 4 }), null, [])).toBe(false)
})

test("arrived matches a message the poll saw before the send reply", () => {
  expect(arrived(one({ after: 2 }), turn(3, "hello"), [])).toBe(true)
  expect(arrived(one({ after: 2 }), turn(3, "hello", member), [])).toBe(false)
  expect(arrived(one({ after: 2 }), turn(3, "different"), [])).toBe(false)
})

test("arrived matches an uncommitted queued row with the same text", () => {
  expect(arrived(one(), null, [queued("q1", "hello")])).toBe(true)
  expect(arrived(one(), null, [queued("q1", "hello", "stale")])).toBe(false)
  expect(arrived(one(), null, [queued("q1", "other")])).toBe(false)
})

test("sendingMsgs uses the real ref once the reply gives a seq, keeping it until then", () => {
  const [pending] = sendingMsgs([one()], "g1", undefined)
  expect(pending?.ref).toBe("sending:k1")
  expect(pending?.sending).toBe(true)
  const [sent] = sendingMsgs([one({ seq: 5 })], "g1", undefined)
  expect(sent?.ref).toBe("5")
  expect(sent?.seq).toBe(5)
})
