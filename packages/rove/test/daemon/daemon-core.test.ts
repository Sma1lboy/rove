import { existsSync, readFileSync } from "node:fs"
import { CURRENT_VERSION } from "@sma1lboy/rove-core/version.ts"
import { daemonCorePath } from "@sma1lboy/rove-daemon/daemon/runtime/daemon-core.ts"
import { afterEach, expect, it } from "vitest"
import { type DaemonHarness, bootDaemonHarness } from "./harness.ts"

let h: DaemonHarness

afterEach(() => h.close())

it("says which Rove it runs from, in daemon.status, hello and daemon.core", async () => {
  h = await bootDaemonHarness()
  const client = h.client()
  const status = await client.request<{ invocation: string[]; dev: boolean }>("daemon.status")
  expect(status.dev).toBe(true)
  expect(existsSync(status.invocation[0] as string)).toBe(true)
  expect(existsSync(status.invocation.at(-1) as string)).toBe(true)
  expect(await client.request("hello", { tasks: false })).toMatchObject({
    invocation: status.invocation,
    dev: true,
  })
  expect(JSON.parse(readFileSync(daemonCorePath(h.dir), "utf8"))).toEqual({
    version: CURRENT_VERSION,
    invocation: status.invocation,
  })
})

it("answers hello from a client that names no version", async () => {
  h = await bootDaemonHarness()
  const raw = await h.rawSocket()
  raw.request("hello", { tasks: false })
  const reply = await raw.nextFrame((frame) => frame.id === "1")
  expect(reply.error).toBeUndefined()
  expect(reply.payload).toMatchObject({ roveVersion: CURRENT_VERSION })
})
