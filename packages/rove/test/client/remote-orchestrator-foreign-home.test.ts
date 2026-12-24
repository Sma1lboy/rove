import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { flushClientLog } from "@sma1lboy/rove-daemon/client/client-log.ts"
import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

const FOREIGN_TASK = {
  id: "01KZZZZZZZZZZZZZZZZZZZZZZZ",
  title: "a sandbox task that is not ours",
  repo: "/sandbox/repo",
  branch: "sandbox/branch",
  worktreePath: "/sandbox/wt",
  kind: "dir",
  status: "backlog",
  pinned: false,
  vendor: "claude",
  createdAt: "2026-08-13T00:00:00.000Z",
  updatedAt: "2026-08-13T00:00:00.000Z",
}

function fakeClient(hello: Record<string, unknown>): RoveDaemonClient {
  return {
    on: () => () => {},
    onLifecycle: () => () => {},
    get isDisposed() {
      return false
    },
    request: (name: string) =>
      name === "hello" ? Promise.resolve({ protocolVersion: 2, minProtocolVersion: 2, ...hello }) : Promise.resolve({}),
    subscribe: () => Promise.resolve({}),
  } as unknown as RoveDaemonClient
}

describe("RemoteOrchestrator home-ownership guard", () => {
  let home: string
  const prev = process.env.ROVE_HOME_DIR

  beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), "rove-orch-home-"))
    process.env.ROVE_HOME_DIR = home
  })

  afterEach(async () => {
    await flushClientLog()
    // biome-ignore lint/performance/noDelete: env must fully unset when it was unset pre-test (assigning undefined leaves the string "undefined").
    if (prev === undefined) delete process.env.ROVE_HOME_DIR
    else process.env.ROVE_HOME_DIR = prev
    await rm(home, { recursive: true, force: true })
  })

  it("refuses a daemon serving a different home, and adopts none of its tasks", async () => {
    const orch = new RemoteOrchestrator(fakeClient({ homeDir: "/repo/packages/rove/.dev-sandbox/home", tasks: [] }), {
      role: "gui",
    })

    await expect(orch.init()).rejects.toThrow(/serves \/repo\/packages\/rove\/\.dev-sandbox\/home/)
    expect(orch.tasksSignal()()).toEqual([])
  })

  it("never lets a foreign daemon's task list reach the sidebar", async () => {
    const orch = new RemoteOrchestrator(fakeClient({ homeDir: "/elsewhere", tasks: [FOREIGN_TASK] }), { role: "gui" })

    await expect(orch.init()).rejects.toThrow(/A sandbox or dev daemon has taken the production socket/)
    expect(orch.tasksSignal()()).toEqual([])
  })

  it("accepts a daemon on the same home and hydrates its tasks", async () => {
    const orch = new RemoteOrchestrator(fakeClient({ homeDir: home, tasks: [FOREIGN_TASK] }), { role: "gui" })

    await orch.init()
    expect(orch.tasksSignal()()).toHaveLength(1)
    expect(orch.connectionStateSignal()()).toBe("online")
  })

  it("accepts a daemon that predates the homeDir field (rolling upgrade)", async () => {
    const orch = new RemoteOrchestrator(fakeClient({ tasks: [FOREIGN_TASK] }), { role: "gui" })

    await orch.init()
    expect(orch.tasksSignal()()).toHaveLength(1)
  })
})
