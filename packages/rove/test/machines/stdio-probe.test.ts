import { expect, test } from "vitest"
import { daemonAnswersLately } from "@sma1lboy/rove-core/machines/stdio-forward.ts"

function machine(path: string) {
  let at = 0
  let asked = 0
  let stopped = 0
  const replies: ((yes: boolean) => void)[] = []
  const ask = (_: string, signal?: AbortSignal) => {
    asked++
    signal?.addEventListener("abort", () => stopped++)
    return new Promise<boolean>((resolve) => replies.push(resolve))
  }
  return {
    asked: () => asked,
    stopped: () => stopped,
    wait: (ms: number) => {
      at += ms
    },
    reply: async (yes: boolean) => {
      replies.shift()?.(yes)
      await Promise.resolve()
    },
    answers: (signal?: AbortSignal) => daemonAnswersLately(path, signal, ask, () => at),
  }
}

test("requests that come together ask the other computer once, and so does the next one", async () => {
  const far = machine("/together")
  const all = Promise.all([far.answers(), far.answers(), far.answers()])
  await far.reply(true)
  expect(await all).toEqual([true, true, true])
  expect(await far.answers()).toBe(true)
  expect(far.asked()).toBe(1)
  far.wait(2_000)
  const later = far.answers()
  await far.reply(true)
  expect(await later).toBe(true)
  expect(far.asked()).toBe(2)
})

test("a computer that did not answer is asked again at once", async () => {
  const far = machine("/away")
  const first = far.answers()
  await far.reply(false)
  expect(await first).toBe(false)
  const second = far.answers()
  await far.reply(true)
  expect(await second).toBe(true)
  expect(far.asked()).toBe(2)
})

test("one that hangs does not hold up requests that come later", async () => {
  const far = machine("/hangs")
  void far.answers()
  far.wait(2_000)
  void far.answers()
  expect(far.asked()).toBe(2)
})

test("a request that is given up stops waiting and leaves the others their answer", async () => {
  const far = machine("/given-up")
  const stop = new AbortController()
  const mine = far.answers(stop.signal)
  const other = far.answers()
  stop.abort()
  expect(await mine).toBe(false)
  expect(far.stopped()).toBe(0)
  await far.reply(true)
  expect(await other).toBe(true)
  expect(far.asked()).toBe(1)
})

test("when nobody waits any more the question is dropped, and the next request asks anew", async () => {
  const far = machine("/nobody")
  const [one, two] = [new AbortController(), new AbortController()]
  const all = Promise.all([far.answers(one.signal), far.answers(two.signal)])
  one.abort()
  two.abort()
  expect(await all).toEqual([false, false])
  expect(far.stopped()).toBe(1)
  const later = far.answers()
  await far.reply(false)
  await far.reply(true)
  expect(await later).toBe(true)
  expect(far.asked()).toBe(2)
})
