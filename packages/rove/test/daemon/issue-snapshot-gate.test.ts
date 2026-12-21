import type { DaemonHandlerContext } from "@sma1lboy/rove-daemon/daemon/runtime/server.ts"
import { describe, expect, it } from "vitest"
import { dispatch, fakeCtx } from "./handler-test-context.ts"

function withSubscribers(ctx: DaemonHandlerContext, answer: boolean | undefined): DaemonHandlerContext {
  return {
    ...ctx,
    daemon: { ...ctx.daemon, ...(answer === undefined ? {} : { hasSubscribersFor: () => answer }) },
  }
}

const MUTATE = { repoRoot: "/repo", op: { type: "create", title: "t" } }

async function snapshotsPublished(answer: boolean | undefined): Promise<number> {
  const { ctx, rec } = fakeCtx()
  await dispatch("issue.mutate", MUTATE, withSubscribers(ctx, answer))
  return rec.published.filter((p) => p.channel === "issue.snapshot").length
}

describe("issue.snapshot publish gate", () => {
  it("publishes when a subscriber is attached", async () => {
    expect(await snapshotsPublished(true)).toBe(1)
  })

  it("skips the publish when nobody is subscribed", async () => {
    expect(await snapshotsPublished(false)).toBe(0)
  })

  it("still returns the snapshot to the CALLER when the publish is skipped", async () => {
    const { ctx } = fakeCtx()
    const result = await dispatch("issue.mutate", MUTATE, withSubscribers(ctx, false))
    expect(result).toMatchObject({ repoRoot: "/repo" })
  })
})
