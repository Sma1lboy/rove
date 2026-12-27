import { mkdtempSync, rmSync } from "node:fs"
import { type Server, type Socket, createServer } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { PanelShowPayload } from "@sma1lboy/rove-daemon/daemon/contracts/channels-events.ts"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const at = vi.hoisted(() => ({ path: "" }))
vi.mock("@sma1lboy/rove-core/machines/discover.ts", () => ({
  discoverMachine: async () => ({ ok: true, status: { socketPath: "/r/d", ptySocketPath: "/r/p" } }),
  learnedFrom: () => ({}),
}))
vi.mock("@sma1lboy/rove-core/machines/tunnel.ts", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  startTunnel: () => ({
    alias: "box",
    daemonSocketPath: at.path,
    ptySocketPath: "",
    state: () => "online",
    onState: () => () => {},
    stop: () => {},
  }),
}))

import { MachineHub } from "@sma1lboy/rove-client/machines/hub.ts"

const task = {
  id: "T-far",
  title: "Far",
  repo: "/r",
  branch: "b",
  worktreePath: "/r/w",
  status: "in_progress",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
}
let dir: string
let server: Server
let hub: MachineHub
const conns = new Set<Socket>()
const panel = (more: object) => ({ taskId: "T-far", view: "browser", url: "http://localhost:5173/", at: 1, ...more })
const event = (name: string, payload: object) => `${JSON.stringify({ type: "event", name, payload })}\n`
const show = (more: object) => {
  for (const conn of conns) conn.write(event("panel.show", panel(more)))
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "rove-hub-panel-"))
  at.path = join(dir, "d.sock")
  server = createServer((conn) => {
    conns.add(conn)
    conn.on("error", () => {})
    conn.on("data", (chunk) => {
      for (const line of String(chunk).split("\n").filter(Boolean)) {
        const frame = JSON.parse(line)
        if (frame.name === "subscribe") {
          conn.write(event("task.snapshot", { tasks: [task] }))
          conn.write(event("panel.show", panel({ at: 1, url: "http://localhost:1/before" })))
        }
        conn.write(`${JSON.stringify({ type: "response", id: frame.id, payload: { tasks: [task], gates: [] } })}\n`)
      }
    })
  })
  await new Promise<void>((resolve) => server.listen(at.path, () => resolve()))
  hub = new MachineHub()
})

afterEach(() => {
  hub.dispose()
  for (const conn of conns) conn.destroy()
  conns.clear()
  server.close()
  rmSync(dir, { recursive: true, force: true })
})

it("passes on what a far session shows, only for that computer's own sessions", async () => {
  const got: PanelShowPayload[] = []
  hub.onPanel((payload) => got.push(payload))
  hub.sync([{ alias: "box", host: "box", auth: { kind: "key" } }])
  await vi.waitFor(() => expect(hub.machinesSignal().get()[0]?.state).toBe("online"))
  expect(got).toEqual([])

  const before = Date.now()
  show({ at: 2, taskId: "T-here" })
  show({ at: 3, url: "file:///etc/passwd" })
  show({ at: 4, view: "files", url: undefined, path: "../../secret" })
  show({ at: 5 })
  show({ at: 5 })
  show({ at: 6, view: "files", url: undefined, path: "docs/a.md" })
  await vi.waitFor(() => expect(got).toHaveLength(2))
  expect(got[0]).toMatchObject({ taskId: "T-far", view: "browser", url: "http://localhost:5173/" })
  expect(got[0]?.at).toBeGreaterThanOrEqual(before)
  expect(got[1]).toMatchObject({ taskId: "T-far", view: "files", path: "docs/a.md" })
})
