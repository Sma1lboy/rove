import { mkdirSync, mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { beforeEach, expect, it, vi } from "vitest"
import { FakeClient, expectApiError, openedTab, stubRuntime, taskFixture } from "./api-handler-fixtures.ts"

const there: Array<[string, Record<string, unknown>]> = []
let refused = false
const far = mkdtempSync(join(tmpdir(), "rove-fork-there-"))

vi.mock("@sma1lboy/rove-core/machines/ssh-args.ts", () => ({ machineSshArgs: () => ["sh", "-c"] }))
vi.mock("@sma1lboy/rove-core/machines/forward.ts", () => ({
  requireMachine: (alias: string) => ({ alias }),
  forwardVerb: async (_entry: unknown, verb: string, params: Record<string, unknown>) => {
    there.push([verb, params])
    if (refused) return { ok: false, error: { code: "FORK_UNSUPPORTED", message: "cannot clone files", data: {} } }
    const id = params.fork ? "R2" : "R1"
    const worktreePath = join(far, id)
    mkdirSync(worktreePath, { recursive: true })
    return {
      ok: true,
      result: { taskId: id, worktreePath, task: { id, repo: "/there/api", branch: id, worktreePath } },
    }
  },
}))

const runtime = stubRuntime({ openTab: openedTab })

function hub() {
  let dir = ""
  const row = () =>
    taskFixture({ kind: "dir", branch: "", worktreePath: dir, workspace: { backend: "remote" } as never })
  return new FakeClient({
    "task.openDir": (payload: unknown) => {
      dir = (payload as { dir: string }).dir
      return { taskId: "t1", task: row() }
    },
    "task.get": () => ({ task: row() }),
  })
}

beforeEach(() => {
  there.length = 0
  refused = false
})

it("add --fork clones a session's files on the computer that has them, and links the clone here", async () => {
  const client = hub()
  await invokeVerb("add", ["--workspace-on", "deck", "--start", "--repo", "/there/api"], { client, runtime })
  const result = await invokeVerb("add", ["--fork", "t1", "--start"], { client, runtime })
  expect(there.at(-1)).toEqual(["add", { "worktree-only": true, fork: "R1" }])
  expect(result).toMatchObject({ machine: "deck", remoteTaskId: "R2", remotePath: join(far, "R2") })
})

it("a computer that cannot clone files refuses with its own reason, and nothing is opened here", async () => {
  const client = hub()
  await invokeVerb("add", ["--workspace-on", "deck", "--start", "--repo", "/there/api"], { client, runtime })
  refused = true
  const opened = client.requestNames.filter((name) => name === "task.openDir").length
  await expectApiError(() => invokeVerb("add", ["--fork", "t1", "--start"], { client, runtime }), "FORK_UNSUPPORTED")
  expect(client.requestNames.filter((name) => name === "task.openDir")).toHaveLength(opened)
})
