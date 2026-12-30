import { expect, test } from "bun:test"
import { createStateCell } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import { CURRENT_VERSION } from "@sma1lboy/rove-core/version.ts"
import { followDaemon, inUse, whileInUse } from "../src/transport/follow.ts"

const newer = { version: "99.0.0", invocation: ["/store/bun", "/store/rove-run.js"] }

function world(busy: () => boolean) {
  const version = createStateCell<string | null>(CURRENT_VERSION)
  const { promise, resolve } = Promise.withResolvers<readonly string[]>()
  let started = false
  const relaunch = async (opts: { proc?: { argv: readonly string[] } }): Promise<never> => {
    started = true
    resolve(opts.proc?.argv ?? [])
    return await new Promise<never>(() => {})
  }
  followDaemon(version, busy, { toFollow: async () => newer, inUse: () => false, relaunch, lookMs: 5 })
  return { version, relaunched: promise, started: () => started }
}

test("a running bridge moves to the daemon's Rove when a newer one takes over, but not under a running install", async () => {
  let installing = true
  const looked = Promise.withResolvers<void>()
  const w = world(() => {
    looked.resolve()
    return installing
  })
  w.version.set("99.0.0")
  await looked.promise
  expect(w.started()).toBe(false)
  installing = false
  expect((await w.relaunched).slice(0, 2)).toEqual([...newer.invocation])
})

test("typing, talking and sending count as in use for a few seconds; reading does not", async () => {
  const later = () => Date.now() + 11_000
  await whileInUse("tasks.list", async () => expect(inUse(later())).toBe(false))
  await whileInUse("voice.stream", async () => expect(inUse(later())).toBe(true))
  expect(inUse()).toBe(true)
  expect(inUse(later())).toBe(false)
})
