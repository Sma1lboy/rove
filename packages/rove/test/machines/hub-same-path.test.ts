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

import { MachineHub, farPathKey } from "@sma1lboy/rove-client/machines/hub.ts"

const SHARED_PATH = "/Users/me/app"
const servers: Server[] = []
const conns = new Set<Socket>()
let hub: MachineHub

const event = (name: string, payload: object) => `${JSON.stringify({ type: "event", name, payload })}\n`

async function computer(alias: string, added: number): Promise<void> {
  const task = {
    id: `T-${alias}`,
    title: alias,
    repo: SHARED_PATH,
    branch: "",
    worktreePath: SHARED_PATH,
    status: "in_progress",
  }
  const server = createServer((conn) => {
    conns.add(conn)
    conn.on("error", () => {})
    conn.on("data", (chunk) => {
      for (const line of String(chunk).split("\n").filter(Boolean)) {
        const frame = JSON.parse(line)
        if (frame.name === "subscribe") {
          conn.write(event("task.snapshot", { tasks: [task] }))
          conn.write(event("worktree.changes", { changes: { [SHARED_PATH]: { added, deleted: 0 } } }))
        }
        const payload = { tasks: [task], gates: [], capabilities: ["worktree.changes"] }
        conn.write(`${JSON.stringify({ type: "response", id: frame.id, payload })}\n`)
      }
    })
  })
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(join(at.dir, `${alias}.sock`), () => resolve()))
}

beforeEach(() => {
  at.dir = mkdtempSync(join(tmpdir(), "rove-hub-path-"))
  hub = new MachineHub()
})

afterEach(() => {
  hub.dispose()
  for (const conn of conns) conn.destroy()
  conns.clear()
  for (const server of servers.splice(0)) server.close()
  rmSync(at.dir, { recursive: true, force: true })
})

it("keeps the change counts of two computers apart when the project is at the same path on both", async () => {
  await computer("one", 3)
  await computer("two", 40)
  hub.sync(["one", "two"].map((alias) => ({ alias, host: alias, auth: { kind: "key" } })))
  const added = (alias: string) => hub.liveSignal().get().changes.get(farPathKey(alias, SHARED_PATH))
  await vi.waitFor(() => expect(added("one")).toMatchObject({ added: 3 }))
  await vi.waitFor(() => expect(added("two")).toMatchObject({ added: 40 }))
})
