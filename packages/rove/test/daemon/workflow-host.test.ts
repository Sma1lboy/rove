import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { DaemonRpcClient } from "@sma1lboy/rove-daemon/client/rpc.ts"
import type { DaemonHandlerContext } from "@sma1lboy/rove-daemon/daemon/handlers/handlers.ts"
import { daemonWorkflowHost } from "@sma1lboy/rove-daemon/daemon/workflow/daemon-host.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { TASK, dispatch, fakeCtx } from "./handler-test-context.ts"

describe("workflows inside the daemon", () => {
  let dir: string
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args], {
      encoding: "utf8",
    }).trim()

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "rove-workflow-host-"))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it("reads the real commit and uncommitted files of a session's worktree", async () => {
    const { ctx } = fakeCtx({ getTask: () => ({ ...TASK, worktreePath: dir }) })
    const host = daemonWorkflowHost(() => ctx)
    expect(await host.facts("t1")).toEqual({ head: null, dirty: false })
    git("init", "-q")
    git("commit", "-q", "--allow-empty", "-m", "start")
    expect(await host.facts("t1")).toEqual({ head: git("rev-parse", "HEAD"), dirty: false })
    writeFileSync(join(dir, "left-over.txt"), "x")
    expect((await host.facts("t1")).dirty).toBe(true)
  })

  it("lists the pull requests Rove has on record for a session, with their state", async () => {
    const status = { provider: "github", checkState: "passing" } as const
    const task = {
      ...TASK,
      branch: "",
      prStatus: { ...status, lifecycle: "merged", number: 7, url: "https://github.com/o/r/pull/7", headSha: "abc" },
      sessionPrs: [{ url: "https://github.com/o/r/pull/8", addedAt: "2026-01-01T00:00:00.000Z" }],
    } as const
    const { ctx } = fakeCtx({ getTask: () => task })
    expect(await daemonWorkflowHost(() => ctx).pullRequests("t1")).toEqual([
      { name: "https://github.com/o/r/pull/7", state: "merged", headSha: "abc" },
      { name: "https://github.com/o/r/pull/8", state: "unknown" },
    ])
  })

  it("keeps the error code of a refused verb, so a full machine means wait and not failure", async () => {
    const selfLink = {
      request: async () => ({ apiVersion: 1, ok: false, error: { code: "ENGINE_LIMIT", message: "full" } }),
    } as unknown as DaemonRpcClient
    const ctx: DaemonHandlerContext = { ...fakeCtx().ctx, selfLink }
    await expect(daemonWorkflowHost(() => ctx).api("add", {})).rejects.toMatchObject({
      code: "ENGINE_LIMIT",
      message: "full",
    })
  })

  it("refuses workflow requests that another computer sends", async () => {
    const ctx: DaemonHandlerContext = { ...fakeCtx().ctx, from: "relay:someone" }
    for (const name of ["workflow.run", "workflow.status", "workflow.stop", "workflow.resume"]) {
      await expect(dispatch(name, { run: "wf-1", script: "return 1", repo: "/r", cwd: "/r" }, ctx)).rejects.toThrow(
        "WORKFLOW_LOCAL_ONLY",
      )
    }
  })
})
