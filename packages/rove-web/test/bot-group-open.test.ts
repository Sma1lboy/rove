import { beforeEach, expect, test } from "bun:test"
import { type GroupThread, type GroupTurn, groupMembers } from "@sma1lboy/rove-core/bots/group.ts"
import { forgetGroup, heldTurns, holdTurns, keepGroup, keptGroup, mergePage } from "../src/bots/bot-group-messages.ts"

const members = groupMembers([
  { id: "alfred", taskId: "T-alfred", name: "Alfred" },
  { id: "yuzu", taskId: "T-yuzu", name: "Yuzu" },
])
const turn = (seq: number, text = `q${seq}`): GroupTurn => ({ seq, text, replies: [], ended: "quiet" })
const span = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => turn(from + i))
const held = (turns: GroupTurn[]) => ({ turns: new Map(turns.map((t) => [t.seq, t])), oldest: turns[0]?.seq ?? null })
const thread = (id: string, seq: number): GroupThread => ({
  group: { id, name: id, members, updated: 1, seq },
  turn: turn(seq),
})
const seqs = (id: string) => [...heldTurns(id).turns.keys()]
const LATEST = Number.MAX_SAFE_INTEGER

beforeEach(() => {
  const data = new Map<string, string>()
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
    },
  })
})

test("a group opened again starts with every message it had, and never another group's", () => {
  holdTurns("g-a", held(span(40, 60)))
  holdTurns("g-b", held(span(1, 3)))
  expect(seqs("g-a")).toEqual(span(40, 60).map((t) => t.seq))
  expect(seqs("g-b")).toEqual([1, 2, 3])
  expect(seqs("g-never-opened")).toEqual([])
})

test("after a reload a group starts with its last messages and its header, until it is dissolved", () => {
  keepGroup("g-kept", thread("g-kept", 60), span(30, 60))
  expect(keptGroup("g-kept")?.thread.group.name).toBe("g-kept")
  expect(seqs("g-kept")).toEqual(span(49, 60).map((t) => t.seq))
  expect(heldTurns("g-kept").oldest).toBe(49)
  forgetGroup("g-kept")
  expect(keptGroup("g-kept")).toBeNull()
  expect(seqs("g-kept")).toEqual([])
})

test("messages written while the group was closed replace the old ones instead of leaving a hole", () => {
  const back = mergePage(held([...span(30, 40), turn(60)]), span(52, 59), 60, 60)
  expect([...back.turns.keys()].sort((a, b) => a - b)).toEqual(span(52, 60).map((t) => t.seq))
  expect(back.oldest).toBe(52)
})

test("a page that touches what is shown is added to it, and the turn being read live is not overwritten", () => {
  const live = turn(60, "live")
  const first = mergePage(held([...span(52, 59), live]), [...span(53, 59), turn(60, "from the page")], LATEST, 60)
  expect(first.turns.get(60)?.text).toBe("live")
  expect(first.oldest).toBe(52)
  const older = mergePage(first, span(44, 51), 52, 60)
  expect(older.turns.size).toBe(17)
  expect(older.oldest).toBe(44)
  expect(mergePage(older, [], 44, 60).oldest).toBe(1)
})
