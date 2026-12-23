import { expect, test } from "bun:test"
import { tmpdir } from "node:os"
import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { guestDeps } from "../src/auth/guest.ts"
import { createBridgeApi } from "../src/ops/api.ts"
import type { BridgeApi } from "../src/ops/types.ts"

const DECK = { alias: "deck", host: "deck", auth: { kind: "key" as const } }
const missing = {
  request: async (_name: string, payload: { taskId?: string }) => {
    throw new Error(`task not found: ${payload?.taskId ?? "t1"}`)
  },
} as unknown as RoveDaemonClient
const bridge = (unheard: () => readonly (typeof DECK)[]) =>
  createBridgeApi(missing, {
    machineOf: () => undefined,
    forward: () => Promise.reject(new Error("no machine holds it")),
    localTasks: () => [],
    unheard,
  })

test("a session this bridge has not seen is not called gone while a computer has yet to answer", async () => {
  const away = bridge(() => [DECK])
  const code = { code: "MACHINE_UNREACHABLE", detail: { machine: "deck" } }
  await expect(away.verb("read-output", ["--task-id", "t1"])).rejects.toMatchObject(code)
  await expect(away.rpc("queue.list", { taskId: "t1" })).rejects.toMatchObject(code)
  await expect(away.rpc("task.get", { taskId: "t1" })).rejects.toMatchObject(code)

  const all = bridge(() => [])
  await expect(all.verb("read-output", ["--task-id", "t1"])).rejects.toMatchObject({ code: "TASK_NOT_FOUND" })
})

test("a guest link outlives a computer that is away: only a session that is gone ends it", async () => {
  const guests = (err: Error) =>
    guestDeps({
      dir: tmpdir(),
      web: { root: tmpdir() },
      api: { rpc: () => Promise.reject(err) } as unknown as BridgeApi,
      transcripts: { subscribe: () => () => {}, poke: () => {} },
      relay: () => undefined,
    }).guests
  const away = Object.assign(new Error('machine "deck" did not answer'), { code: "MACHINE_UNREACHABLE" })
  await expect(guests(away)?.share("t1")).rejects.toMatchObject({ code: "MACHINE_UNREACHABLE" })
  await expect(guests(new Error("task not found: t1"))?.share("t1")).rejects.toMatchObject({ code: "TASK_NOT_FOUND" })
})
