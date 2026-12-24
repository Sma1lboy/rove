import { afterEach, beforeEach, expect, test } from "bun:test"
import { TERMINAL_OPS } from "../src/ops/session/terminal.ts"
import { taskOpDeps } from "../src/ops/tasks/tasks-shared.ts"
import { TASK_OPS } from "../src/ops/tasks/tasks.ts"
import type { BridgeApi } from "../src/ops/types.ts"
import { BridgeError } from "../src/transport/protocol.ts"

const FAR = "01MAFAR0000000000000000000"
const CODE = "01MACODE000000000000000000"
const base = { repo: "/there/api", source: FAR, baseBranch: "feat/x", prompt: "try it", engine: "codex" }

const real = { ...taskOpDeps }
let remembered: string[] = []
beforeEach(() => {
  remembered = []
  taskOpDeps.rememberEngine = (engine) => void remembered.push(engine)
})
afterEach(() => void Object.assign(taskOpDeps, real))

async function fork(args: Record<string, unknown>, place: Partial<BridgeApi>, refuse = false) {
  const calls: { name: string; argv: readonly string[]; machine: string | undefined }[] = []
  const api: BridgeApi = {
    async verb<T>(name: string, argv: readonly string[], machine?: string): Promise<T> {
      calls.push({ name, argv, machine })
      if (name === "get-task") return { task: { repo: "/there/api", worktreePath: "/there/wt" } } as T
      if (refuse && argv[0]?.startsWith("--fork=")) throw new BridgeError("FORK_UNSUPPORTED", "no clones")
      return { taskId: "NEW" } as T
    },
    async rpc<T>(): Promise<T> {
      return {} as T
    },
    ...place,
  }
  return { result: await TERMINAL_OPS["tab.forkTask"]?.run(args, { api }), calls }
}

test("a session on another computer is forked there, and so is the plain start when it cannot be cloned", async () => {
  const there = { machineOf: () => "deck" }
  const done = await fork({ ...base, forkFrom: FAR }, there)
  expect(done.result).toEqual({ taskIds: ["NEW"], forked: true })
  expect(done.calls).toEqual([
    { name: "add", argv: [`--fork=${FAR}`, "--title=try it", "--prompt=try it", "--command=codex"], machine: "deck" },
  ])
  const refused = await fork({ ...base, forkFrom: FAR }, there, true)
  expect(refused.result).toEqual({ taskIds: ["NEW"], forkRefused: "no clones" })
  expect(refused.calls[1]).toEqual({
    name: "add",
    argv: ["--repo=/there/api", "--base-branch=feat/x", "--prompt=try it", "--command=codex"],
    machine: "deck",
  })
  expect(remembered).toEqual([])
})

test("with the agent here and the files there, another branch starts in the repo that computer has", async () => {
  const { calls } = await fork({ ...base, repo: "/here/link" }, { codeOf: () => ({ machine: "deck", taskId: CODE }) })
  expect(calls).toEqual([
    { name: "get-task", argv: [`--task-id=${CODE}`], machine: "deck" },
    {
      name: "add",
      argv: ["--repo=/there/api", "--workspace-on=deck", "--base-branch=feat/x", "--prompt=try it", "--command=codex"],
      machine: undefined,
    },
  ])
  expect(remembered).toEqual(["codex"])
})

test("rerunning a session names the repo of the computer that has its files", async () => {
  const link = { id: FAR, kind: "dir", repo: "/here/link", worktreePath: "/here/link", vendor: "claude", prompt: "go" }
  const code = { id: CODE, repo: "/there/api", worktreePath: "/there/wt", baseRef: "main" }
  const api: BridgeApi = {
    verb: async <T>(_name: string, _argv: readonly string[], machine?: string) =>
      ({ task: machine === "deck" ? code : link }) as T,
    rpc: async <T>() => ({}) as T,
    codeOf: () => ({ machine: "deck", taskId: CODE }),
  }
  const read = (args: object) => TASK_OPS["task.get"]?.run({ taskId: FAR, ...args }, { api } as never)
  expect(await read({ rerun: true })).toMatchObject({
    task: { repo: "/there/api", baseRef: "main", prompt: "go", codeOn: { machine: "deck" } },
  })
  expect(await read({})).toMatchObject({ task: { repo: "/here/link" } })
})

test("a session on another computer keeps an engine only that computer has", async () => {
  const task = { id: FAR, repo: "/there/api", worktreePath: "/there/wt", vendor: "claude", command: "helper" }
  const engines = [
    { id: "claude", name: "Claude", command: "claude", protocol: "claude" },
    { id: "helper", name: "Helper", command: "helper", protocol: "claude" },
  ]
  const api: BridgeApi = {
    verb: async <T>(name: string, _argv: readonly string[], machine?: string) =>
      (name === "engine-list" ? { engines: machine === "deck" ? engines : [] } : { task }) as T,
    rpc: async <T>() => ({}) as T,
    machineOf: () => "deck",
  }
  const got = await TASK_OPS["task.get"]?.run({ taskId: FAR }, { api } as never)
  expect(got).toMatchObject({ task: { engine: "helper" } })
})
