import { describe, expect, test } from "bun:test"
import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { taskOpDeps } from "../src/ops/tasks/tasks-shared.ts"
import type { BridgeApi } from "../src/ops/types.ts"
import { createRoveOps } from "../src/rove-ops.ts"
import { isolateTaskOpDeps } from "./task-ops-harness.ts"

isolateTaskOpDeps()

describe("task.create", () => {
  test("remembers the chosen engine as last active", async () => {
    const remembered: string[] = []
    taskOpDeps.rememberEngine = (id) => remembered.push(id)
    const api: BridgeApi = {
      verb: async <T>() => ({ taskId: "T2" }) as T,
      rpc: () => Promise.reject(new Error("unused")),
    }
    const ops = createRoveOps({} as RoveDaemonClient, undefined, api)
    await ops.createTask({ repo: "/r", engine: "antigravity", prompt: "hi" })
    expect(remembered).toEqual(["antigravity"])
  })
})
