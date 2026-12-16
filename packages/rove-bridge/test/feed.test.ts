import { afterEach, beforeEach, expect, jest, test } from "bun:test"
import { TaskFeed } from "../src/feeds/feed.ts"
import type { TasksPayload } from "../src/transport/protocol.ts"

const rows = (id: string) => ({ tasks: [{ id }], attention: [], gates: [] }) as unknown as TasksPayload
const settle = () => Promise.resolve().then().then().then()

beforeEach(() => jest.useFakeTimers())
afterEach(() => jest.useRealTimers())

async function advance(ms: number) {
  jest.advanceTimersByTime(ms)
  await settle()
}

function feedCosting(cost: number) {
  const clock = { now: 1_000 }
  const state = { payload: rows("A") }
  const feed = new TaskFeed(
    async () => {
      clock.now += cost
      return state.payload
    },
    () => clock.now,
  )
  const pushed: string[] = []
  feed.subscribe((p) => pushed.push(p.tasks[0]?.id ?? ""))
  return { feed, clock, state, pushed }
}

test("a change waits in proportion to what a read costs, not a fixed time", async () => {
  const cheap = feedCosting(2)
  cheap.feed.poke()
  await advance(0)
  expect(cheap.pushed).toEqual(["A"])
  cheap.state.payload = rows("B")
  cheap.feed.poke()
  await advance(7)
  expect(cheap.pushed).toEqual(["A"])
  await advance(1)
  expect(cheap.pushed).toEqual(["A", "B"])

  const slow = feedCosting(100)
  slow.feed.poke()
  await advance(0)
  slow.state.payload = rows("B")
  slow.feed.poke()
  await advance(249)
  expect(slow.pushed).toEqual(["A"])
  await advance(1)
  expect(slow.pushed).toEqual(["A", "B"])
})

test("changes that arrive during the wait share one read", async () => {
  const { feed, state, pushed } = feedCosting(20)
  feed.poke()
  await advance(0)
  state.payload = rows("B")
  feed.poke()
  state.payload = rows("C")
  feed.poke()
  state.payload = rows("D")
  feed.poke()
  await advance(80)
  expect(pushed).toEqual(["A", "D"])
})

test("a change while nobody listens is read again by the next client, not served from the old snapshot", async () => {
  const state = { payload: rows("A") }
  const feed = new TaskFeed(async () => state.payload)
  expect((await feed.current()).tasks[0]?.id).toBe("A")
  state.payload = rows("B")
  feed.poke()
  expect((await feed.current()).tasks[0]?.id).toBe("B")
  state.payload = rows("C")
  expect((await feed.current()).tasks[0]?.id).toBe("B")
})

test("a change during a read in flight gets a read of its own, shared by everyone who asked meanwhile", async () => {
  jest.useRealTimers()
  const state = { payload: rows("A"), reads: 0 }
  const gate = Promise.withResolvers<void>()
  const feed = new TaskFeed(async () => {
    state.reads += 1
    const seen = state.payload
    if (state.reads === 1) await gate.promise
    return seen
  })
  const pushed: string[] = []
  feed.subscribe((p) => pushed.push(p.tasks[0]?.id ?? ""))
  const first = feed.refresh()
  state.payload = rows("B")
  const later = [feed.refresh(), feed.current(), feed.refresh()]
  gate.resolve()
  expect((await first).tasks[0]?.id).toBe("A")
  expect((await Promise.all(later)).map((p) => p.tasks[0]?.id)).toEqual(["B", "B", "B"])
  expect(state.reads).toBe(2)
  expect(pushed).toEqual(["A", "B"])
})
