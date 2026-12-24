import { expect, test } from "bun:test"
import { codeHome, linkedCheckouts, withCodeThere } from "../src/feeds/far/code.ts"
import { createBridgeApi } from "../src/ops/api.ts"
import { prChecksOps } from "../src/ops/git/pr-checks.ts"
import { taskOps } from "../src/ops/tasks/taskops.ts"
import { TASK_OPS } from "../src/ops/tasks/tasks.ts"
import { createRoveOps } from "../src/rove-ops.ts"

const PATH = "/far/wt"
const URL = "https://github.com/o/r/pull/9"

function linked(fail?: Error) {
  const here: string[] = []
  const there: unknown[] = []
  const client = {
    request: async (name: string) => {
      here.push(name)
      return {}
    },
  } as never
  const api = createBridgeApi(client, {
    machineOf: () => undefined,
    codeOf: (id) => (id === "link" ? { machine: "mac", taskId: "code" } : undefined),
    localTasks: () => [{ id: "link" }, { id: "near" }] as never,
    request: async (alias, name, payload) => {
      there.push([alias, name, payload])
      if (fail) throw fail
      return { pr: null }
    },
    forward: async (alias, verb, params) => {
      there.push([alias, verb, params])
      const task = { id: "code", worktreePath: PATH, branch: "feat", prStatus: { number: 9, url: URL } }
      return { apiVersion: 1, ok: true, result: { task } } as never
    },
  })
  return { api, here, there }
}

test("requests about the code go once to the record on the computer that has it, and the session's own stay here", async () => {
  const { api, here, there } = linked()
  await api.rpc("pr.merge", { taskId: "link", url: URL, headSha: "a" })
  await api.rpc("task.landPreflight", { taskId: "link", prs: true })
  expect(there).toEqual([
    ["mac", "pr.merge", { taskId: "code", url: URL, headSha: "a" }],
    ["mac", "task.landPreflight", { taskId: "code", prs: true }],
  ])
  expect(here).toEqual([])
  await api.rpc("task.rename", { taskId: "link", title: "x" })
  await api.rpc("pr.check", { taskId: "near" })
  expect(here).toEqual(["task.rename", "pr.check"])
})

test("a merge whose computer is away is refused, not run here or sent again", async () => {
  const { api, here, there } = linked(Object.assign(new Error("away"), { code: "MACHINE_UNREACHABLE" }))
  await expect(api.rpc("pr.merge", { taskId: "link" })).rejects.toMatchObject({ code: "MACHINE_UNREACHABLE" })
  expect(there).toHaveLength(1)
  expect(here).toEqual([])
})

test("a push whose other repositories that computer could not name reaches the page as unconfirmed", async () => {
  const answer = { branch: "feat", pushed: true, pr: { url: URL }, othersUnread: true }
  const api = createBridgeApi({} as never, {
    machineOf: () => "mac",
    forward: async () => ({ apiVersion: 1, ok: true, result: answer }) as never,
  })
  const { published } = await createRoveOps({} as never, undefined, api).landTask("t", "squash")
  expect(published).toMatchObject({ prUrl: URL, othersUnread: true })
})

test("Create PR, renaming the branch and the list of checks read the branch over there", async () => {
  const { api, there } = linked()
  const { prompt } = (await taskOps()["task.prompt"]?.run({ taskId: "link", kind: "createPR" }, { api })) as {
    prompt: string
  }
  expect(prompt).toContain("The current branch is feat.")
  await TASK_OPS["task.setBranch"]?.run({ taskId: "link", branch: "fix" }, { api })
  expect(there.at(-1)).toEqual(["mac", "update", { "task-id": "code", branch: "fix" }])
  const asked: string[] = []
  const gh = async (args: readonly string[]) => {
    asked.push(args[2] as string)
    return { ok: true as const, stdout: "{}" }
  }
  await prChecksOps({ gh: gh as never, now: Date.now })["pr.checks"]?.run({ taskId: "link" }, { api })
  expect(asked).toEqual([URL])
})

test("the row shows the branch, changes and PR from there, and cannot finish while that computer is away", () => {
  const row = { id: "link", kind: "dir", branch: "", pr: null } as never
  const tasks = [{ id: "link", workspace: { backend: "remote", machine: "mac", path: PATH } }] as never
  const checkout = (stale: boolean, workspace = PATH, owns = true) =>
    [
      {
        id: "code",
        branch: "feat",
        ownsBranch: owns,
        workspace,
        machine: { id: "mac", label: "mac", ...(stale ? { stale } : {}) },
        changes: { added: 1, deleted: 0 },
        pr: { number: 9 },
        prChip: "open",
      },
    ] as never
  expect(withCodeThere([row], tasks, checkout(false))[0]).toMatchObject({
    id: "link",
    kind: "dir",
    branch: "feat",
    ownsBranch: true,
    pr: { number: 9 },
    changes: { added: 1 },
  })
  expect(withCodeThere([row], tasks, checkout(true))[0]?.ownsBranch).toBe(false)
  expect(withCodeThere([row], tasks, checkout(false, PATH, false))[0]?.ownsBranch).toBe(false)
  expect(withCodeThere([row], tasks, checkout(false, "/other"))[0]).toBe(row)
})

test("a session that lost the link to its files is refused, never treated as local", () => {
  const lost = { id: "link", title: "x", worktreePath: "/nowhere", workspace: { backend: "remote" } } as never
  expect(() => codeHome(lost)).toThrow("nothing was done")
  expect(codeHome({ id: "near", worktreePath: "/w" } as never)).toBeUndefined()
})

test("the record there is found whether or not that computer lists it", () => {
  const tasks = [{ id: "link", workspace: { backend: "remote", machine: "mac", path: PATH } }] as never
  const code = { id: "code", worktreePath: PATH }
  const helper = { id: "helper", worktreePath: PATH, sharesWorkspaceOf: "code" }
  expect(linkedCheckouts(tasks, [helper, code, { id: "other", worktreePath: "/o" }] as never)).toEqual([code] as never)
})
