import { existsSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { FakeClient, expectApiError, openedTab, stubRuntime, taskFixture } from "./api-handler-fixtures.ts"

const there: Array<[string, Record<string, unknown>]> = []
const NOT_A_REPO = { ok: false, error: { code: "NOT_A_REPO", message: "not a git repository", data: {} } }

vi.mock("@sma1lboy/rove-core/machines/ssh-args.ts", () => ({ machineSshArgs: () => ["sh", "-c"] }))
vi.mock("@sma1lboy/rove-core/machines/forward.ts", () => ({
  requireMachine: (alias: string) => ({ alias }),
  forwardVerb: async (_entry: unknown, verb: string, params: Record<string, unknown>) => {
    there.push([verb, params])
    return verb === "add" ? NOT_A_REPO : { ok: true, result: { repos: [] } }
  },
  machineRequest: async (_entry: unknown, name: string, payload: { dir?: string }) => {
    there.push([name, payload])
    return { task: { id: "R1", kind: "dir", repo: payload.dir, worktreePath: payload.dir, branch: "" } }
  },
}))

function hub() {
  const task = taskFixture({ kind: "dir", branch: "" })
  return new FakeClient({ "task.openDir": () => ({ taskId: "t1", task }), "task.setCommand": () => ({}) })
}

const runtime = stubRuntime({ openTab: openedTab })
const add = (client: FakeClient, ...argv: string[]) =>
  invokeVerb("add", ["--workspace-on", "deck", "--start", ...argv], { client, runtime })

describe("add --workspace-on with a folder that is not a git repository", () => {
  beforeEach(() => {
    there.length = 0
  })

  it("starts the session in the folder itself: no worktree is cut, and the folder is opened in place there", async () => {
    const folder = mkdtempSync(join(tmpdir(), "rove-plain-"))
    writeFileSync(join(folder, "notes.txt"), "keep me\n")
    const client = hub()
    const result = await add(client, "--repo", folder)
    expect(there.map(([name]) => name)).toEqual(["add", "task.openDir", "task.worktreeOnly", "repo-list"])
    expect(there[1]?.[1]).toEqual({ dir: folder })
    expect(client.requests[0]?.payload).toMatchObject({ remote: true })
    expect(result).toMatchObject({ machine: "deck", remoteTaskId: "R1", remotePath: folder, worktree: false })
    expect(existsSync(join(folder, "notes.txt"))).toBe(true)
  })

  it("starts on the engine --command names", async () => {
    const folder = mkdtempSync(join(tmpdir(), "rove-plain-"))
    const command = "claude --model opus"
    expect(await add(hub(), "--repo", folder, "--command", command)).toMatchObject({ engine: { command } })
  })

  it("refuses a flag that needs a repository, before anything is opened there", async () => {
    const folder = mkdtempSync(join(tmpdir(), "rove-plain-"))
    const client = hub()
    await expectApiError(() => add(client, "--repo", folder, "--base-branch", "main"), "NOT_A_REPO")
    expect(there.map(([name]) => name)).toEqual(["add"])
    expect(client.requestNames).toEqual([])
  })

  it("a path that is not a folder there stays NOT_A_REPO, and the session opened for it is removed", async () => {
    const client = hub()
    await expectApiError(() => add(client, "--repo", join(tmpdir(), "rove-no-such-folder")), "NOT_A_REPO")
    expect(there.at(-1)).toEqual(["delete", { "task-id": "R1", wait: true, force: true }])
    expect(client.requestNames).toEqual([])
  })
})
