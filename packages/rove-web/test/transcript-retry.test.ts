import { expect, test } from "bun:test"
import { BridgeRequestError } from "../src/bridge.ts"
import { readUntilLoaded } from "../src/transcript/transcript-load.ts"

function run(errors: readonly unknown[], shown = false) {
  const stuck: boolean[] = []
  let reads = 0
  let opens = 0
  const result = readUntilLoaded({
    read: async () => {
      const err = errors[reads++]
      if (err) throw err
      return "page"
    },
    whenOpen: async () => {
      opens++
    },
    alive: () => true,
    shown: () => shown,
    onStuck: (_err, gone) => stuck.push(gone),
    sleep: async () => {},
  })
  return { result, stuck, opens: () => opens }
}

const down = new BridgeRequestError("NOT_CONNECTED", "not connected to rove")
const restarting = new BridgeRequestError("DAEMON_UNREACHABLE", "the rove daemon is not answering")

test("a read that fails while the connection or the daemon is down loads once they are back, with no error shown", async () => {
  const r = run([down, down, restarting, restarting])
  expect(await r.result).toBe("page")
  expect(r.opens()).toBe(2)
  expect(r.stuck).toEqual([])
})

test("a read that keeps failing shows why and still loads when it recovers", async () => {
  const r = run(Array(8).fill(restarting))
  expect(await r.result).toBe("page")
  expect(r.stuck.every((gone) => !gone)).toBe(true)
  expect(r.stuck.length).toBeGreaterThan(0)
})

test("content already on screen is never replaced by a passing failure", async () => {
  const r = run(Array(8).fill(restarting), true)
  expect(await r.result).toBe("page")
  expect(r.stuck).toEqual([])
})

test("a session that does not exist stops at once with the reason", async () => {
  const r = run([new BridgeRequestError("TASK_NOT_FOUND", "task not found: T1")])
  expect(await r.result).toBeNull()
  expect(r.stuck).toEqual([true])
})
