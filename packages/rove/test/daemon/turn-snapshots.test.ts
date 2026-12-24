import { checkpointAfter, checkpointBefore } from "@sma1lboy/rove-daemon/daemon/checkpoints/turn-snapshots.ts"
import type { CheckpointKind, CheckpointRecord } from "@sma1lboy/rove-daemon/daemon/contracts/checkpoint-contracts.ts"
import { expect, it } from "vitest"

const ME = "t1::tab-1"
const MINUTE = 60_000
const shot = (n: number, kind: CheckpointKind | undefined, minute: number, who = ME) =>
  ({ n, at: new Date(minute * MINUTE).toISOString(), who, ...(kind ? { kind } : {}) }) as CheckpointRecord
const after = (all: CheckpointRecord[], from: number, to: number, next?: number) =>
  checkpointAfter(all, ME, { from: from * MINUTE, to: to * MINUTE }, next && next * MINUTE)?.n

it("an answer whose snapshots are gone does not borrow a later turn's", () => {
  const later = [shot(40, "start", 90), shot(41, undefined, 92)]
  expect(after(later, 1, 2)).toBeUndefined()
  expect(after(later, 1, 2, 5)).toBeUndefined()
  expect(after(later, 1, 2, 90)).toBe(40)
  expect(after([shot(1, "start", 1), shot(2, undefined, 8)], 1, 2, 5)).toBeUndefined()
})

it("a turn that went on after its first stop ends at its last one", () => {
  const all = [shot(1, "start", 1), shot(2, undefined, 2), shot(3, undefined, 2.05), shot(4, "start", 9)]
  expect(after(all, 1, 2.04, 9)).toBe(3)
  expect(after(all, 1, 2.04)).toBe(3)
})

it("a message sent before the stopped turn was seen to end has no snapshot, rather than the earlier turn's", () => {
  const all = [shot(1, "start", 1), shot(2, undefined, 8)]
  expect(checkpointBefore(all, ME, 1 * MINUTE)?.n).toBe(1)
  expect(checkpointBefore(all, ME, 3 * MINUTE)).toBeUndefined()
  expect(checkpointBefore(all, ME, 9 * MINUTE)?.n).toBe(2)
})

it("a start belongs to the message nearest to it, not to every message within half a minute", () => {
  const all = [shot(1, "start", 1), shot(2, undefined, 1.35), shot(3, "start", 1.4)]
  const sent = [1, 1.2, 1.4].map((minute) => minute * MINUTE)
  expect(sent.map((at) => checkpointBefore(all, ME, at, sent)?.n)).toEqual([1, undefined, 3])
  const turn = { from: 1 * MINUTE, to: 1.15 * MINUTE }
  expect(checkpointAfter(all, ME, turn, 1.2 * MINUTE, sent)).toBeUndefined()
})
