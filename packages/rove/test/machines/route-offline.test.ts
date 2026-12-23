import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { homeDir } from "@sma1lboy/rove-core/env.ts"
import { routeTarget } from "@sma1lboy/rove-core/machines/forward.ts"
import { clearUnreachable } from "@sma1lboy/rove-core/machines/reachability.ts"
import { addMachine } from "@sma1lboy/rove-core/machines/registry.ts"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const net = vi.hoisted(() => ({ up: new Set<string>() }))
vi.mock("@sma1lboy/rove-core/machines/tunnel.ts", () => ({
  ensureForwards: async ({ alias }: { alias: string }) => net.up.has(alias),
}))

const HOLDS: Record<string, string> = { desk: "on-desk", deck: "on-deck" }
const route = (taskId: string) => routeTarget({ taskId, isLocalTask: async (id) => id === "here" })

beforeEach(() => {
  for (const [i, alias] of Object.keys(HOLDS).entries())
    addMachine(alias, {
      host: "",
      auth: { kind: "key" },
      relay: { id: `${i}123456789abcdef`, server: "http://127.0.0.1:9", hostName: alias },
    })
  vi.spyOn(RoveDaemonClient.prototype, "request").mockImplementation(async function (this: RoveDaemonClient) {
    const alias = Object.keys(HOLDS).find((name) => this.socketPath.includes(name)) ?? ""
    return { tasks: [{ id: HOLDS[alias] }] } as never
  })
})
afterEach(() => {
  for (const alias of Object.keys(HOLDS)) clearUnreachable(alias)
  vi.restoreAllMocks()
})

it("a session nobody who answered holds is only missing once every computer answered", async () => {
  net.up = new Set(["desk"])
  expect(await route("here")).toBeNull()
  expect((await route("on-desk"))?.alias).toBe("desk")
  await expect(route("on-deck")).rejects.toMatchObject({
    code: "MACHINE_UNREACHABLE",
    message: 'machine "deck" did not answer',
    data: { machine: "deck", hint: expect.stringContaining("still there") },
  })
})

it("a session deleted here is not looked for on a computer that is away: its history and a second delete still work", async () => {
  net.up = new Set(["desk"])
  const at = join(homeDir(), ".rove", "tasks.json")
  mkdirSync(dirname(at), { recursive: true })
  writeFileSync(at, JSON.stringify({ tasks: [], removed: [{ id: "was-here", at: new Date().toISOString() }] }))
  expect(await route("was-here")).toBeNull()
  await expect(route("never-here")).rejects.toMatchObject({ code: "MACHINE_UNREACHABLE" })
})

it("a computer that came back is found by the next command, not a minute later", async () => {
  net.up = new Set(["desk"])
  await expect(route("on-deck")).rejects.toMatchObject({ code: "MACHINE_UNREACHABLE" })
  net.up = new Set(["desk", "deck"])
  expect((await route("on-deck"))?.alias).toBe("deck")
})

it("a session no computer holds is missing", async () => {
  net.up = new Set(["desk", "deck"])
  expect((await route("on-deck"))?.alias).toBe("deck")
  expect(await route("nowhere")).toBeNull()
})
