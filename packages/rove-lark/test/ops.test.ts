import { describe, expect, it } from "bun:test"
import { ApiError } from "@sma1lboy/rove-api/cli/api/verbs/types.ts"
import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { createLarkOps } from "../src/ops.ts"

const client = { request: async () => ({}) } as unknown as DaemonRpc

describe("createLarkOps.send", () => {
  it("restarts an engine that exited into its shell, then delivers the message", async () => {
    const verbs: string[] = []
    let sends = 0
    const ops = createLarkOps(client, {
      reviveWaitMs: 500,
      revivePollMs: 5,
      invoke: async (verb, argv) => {
        verbs.push(verb === "tab-revive" ? `${verb} ${argv.join(" ")}` : verb)
        if (verb === "send" && ++sends <= 2) throw new ApiError("plain shell", "ENGINE_NOT_RUNNING")
        return { ok: true }
      },
    })
    await ops.send("t1", "tab-1", "[Lark] hello")
    expect(verbs).toEqual(["send", "tab-revive --task-id t1 --tab tab-1 --restart-exited", "send", "send"])
  })

  it("fails the send when the engine did not take the message", async () => {
    const ops = createLarkOps(client, {
      invoke: async () => {
        throw new ApiError("paste did not land", "NOT_DELIVERED")
      },
    })
    await expect(ops.send("t1", "tab-1", "[Lark] hello")).rejects.toMatchObject({ code: "NOT_DELIVERED" })
  })
})
