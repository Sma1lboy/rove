import { mkdtempSync, rmSync } from "node:fs"
import { type Server, type Socket, createServer } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const at = vi.hoisted(() => ({ dir: "" }))
vi.mock("@sma1lboy/rove-core/machines/discover.ts", () => ({
  discoverMachine: async () => ({ ok: true, status: { socketPath: "/r/d", ptySocketPath: "/r/p" } }),
  learnedFrom: () => ({}),
}))
vi.mock("@sma1lboy/rove-core/machines/tunnel.ts", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  startTunnel: ({ alias }: { alias: string }) => ({
    alias,
    daemonSocketPath: `${at.dir}/${alias}.sock`,
    ptySocketPath: "",
    state: () => "online",
    onState: () => () => {},
    stop: () => {},
  }),
}))

import { MachineHub } from "@sma1lboy/rove-client/machines/hub.ts"
import { addMachine } from "@sma1lboy/rove-core/machines/registry.ts"

const SAME = { hostname: "studio", homeDir: "/Users/me", daemonPid: 7 }
const servers: Server[] = []
const conns = new Set<Socket>()
let hub: MachineHub

const event = (name: string, payload: object) => `${JSON.stringify({ type: "event", name, payload })}\n`

async function computer(alias: string): Promise<void> {
  const task = { id: "T-far", title: alias, repo: "/r", branch: "", worktreePath: "/r/w", status: "in_progress" }
  const server = createServer((conn) => {
    conns.add(conn)
    conn.on("error", () => {})
    conn.on("data", (chunk) => {
      for (const line of String(chunk).split("\n").filter(Boolean)) {
        const frame = JSON.parse(line)
        if (frame.name === "subscribe") {
          conn.write(event("task.snapshot", { tasks: [task] }))
        }
        const payload = { tasks: [task], gates: [], ...SAME }
        conn.write(`${JSON.stringify({ type: "response", id: frame.id, payload })}\n`)
      }
    })
  })
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(join(at.dir, `${alias}.sock`), () => resolve()))
}

beforeEach(() => {
  at.dir = mkdtempSync(join(tmpdir(), "rove-hub-twin-"))
  vi.stubEnv("ROVE_HOME_DIR", at.dir)
  hub = new MachineHub()
})

afterEach(() => {
  hub.dispose()
  for (const conn of conns) conn.destroy()
  conns.clear()
  for (const server of servers.splice(0)) server.close()
  vi.unstubAllEnvs()
  rmSync(at.dir, { recursive: true, force: true })
})

it("lists the sessions of a computer that was added under two names once", async () => {
  await computer("one")
  await computer("two")
  for (const alias of ["one", "two"]) addMachine(alias, { host: alias, auth: { kind: "key" }, identity: SAME })
  const ids = () =>
    hub
      .tasksSignal()
      .get()
      .map((task) => String(task.id))
  hub.sync()
  await vi.waitFor(() => expect(ids()).toEqual(["T-far"]))
  expect(hub.machinesSignal().get()).toMatchObject([{ alias: "one", state: "online" }])
  hub.sync(["one", "two"].map((alias) => ({ alias, host: alias, auth: { kind: "key" } })))
  await vi.waitFor(() => expect(hub.machinesSignal().get()[1]).toMatchObject({ state: "online", duplicateOf: "one" }))
  expect(ids()).toEqual(["T-far"])
})
