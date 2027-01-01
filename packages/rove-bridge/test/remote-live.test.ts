import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test"
import { defaultApiRuntime } from "@sma1lboy/rove-api/cli/api/runtime/runtime.ts"
import { farPathKey } from "@sma1lboy/rove-client/machines/hub.ts"
import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import * as bridgeApi from "../src/ops/api.ts"
import type { BridgeApi } from "../src/ops/types.ts"
import { createRoveOps } from "../src/rove-ops.ts"

const far = {
  id: "FAR",
  title: "on the mac",
  repo: "/Users/me/app",
  branch: "fix/x",
  worktreePath: "/Users/me/.rove/worktrees/app/fix-x",
  kind: "task",
  status: "in_progress",
  pinned: false,
  createdAt: "2026-10-21T00:00:00.000Z",
  updatedAt: "2026-10-21T00:00:00.000Z",
  origin: { machineId: "mac", hostLabel: "mac" },
} as unknown as SerializedTask

describe("a task on another machine in the feed", () => {
  beforeEach(() => {
    spyOn(defaultApiRuntime, "liveTaskIds").mockResolvedValue(null)
    spyOn(bridgeApi, "createBridgeApi").mockReturnValue({ verb: async () => ({ engines: [] }) } as unknown as BridgeApi)
  })
  afterEach(() => mock.restore())

  const client = {
    request: async (name: string) => (name === "task.list" ? { tasks: [] } : { items: [] }),
  } as unknown as RoveDaemonClient
  const base = { changes: () => null, tokens: () => new Map(), gates: () => [], remote: () => [far] }

  test("carries what its machine pushes: engine state and worktree changes", async () => {
    const ops = createRoveOps(client, {
      ...base,
      remoteLive: () => ({
        activity: new Map([["FAR", { state: "running", at: Date.now() }]]),
        changes: new Map([[farPathKey("mac", far.worktreePath ?? ""), { added: 3, deleted: 1, files: 2 }]]) as never,
        tokens: new Map(),
      }),
    })
    const [row] = (await ops.tasks()).tasks
    expect(row?.id).toBe("FAR")
    expect(row?.machine?.id).toBe("mac")
    expect(row?.activity?.state).toBe("running")
    expect(row?.changes).toMatchObject({ added: 3, deleted: 1 })
  })

  test("its Diff is read there each time, whatever this computer knows about the same path", async () => {
    let reads = 0
    const verb = async () => ({ base: "main", files: [{ path: `read-${++reads}` }] })
    const api = { machineOf: () => "mac", verb } as unknown as BridgeApi
    const changes = () => new Map([[far.worktreePath, { added: 9, deleted: 9 }]]) as never
    const ops = createRoveOps(client, { ...base, changes }, api)
    expect((await ops.diffFiles("FAR")).files).toMatchObject([{ path: "read-1" }])
    expect((await ops.diffFiles("FAR")).files).toMatchObject([{ path: "read-2" }])
    expect((await ops.tasks()).tasks[0]?.changes).toBeUndefined()
  })

  test("without pushed readings it stays unknown rather than idle", async () => {
    const [row] = (await createRoveOps(client, base).tasks()).tasks
    expect(row?.activity?.state).not.toBe("running")
    expect(row?.changes).toBeUndefined()
  })
})
