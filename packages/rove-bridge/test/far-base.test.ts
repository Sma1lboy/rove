import { afterEach, expect, spyOn, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { argvToParams } from "@sma1lboy/rove-api/cli/api/runtime/invoke.ts"
import { forwardVerb } from "@sma1lboy/rove-core/machines/forward.ts"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { TERMINAL_OPS } from "../src/ops/session/terminal.ts"
import { taskOpDeps } from "../src/ops/tasks/tasks-shared.ts"
import { TASK_OPS } from "../src/ops/tasks/tasks.ts"
import type { BridgeApi } from "../src/ops/types.ts"
import { BridgeError } from "../src/transport/protocol.ts"

const FAR = "01MAFAR0000000000000000000"
const deck = { alias: "deck", host: "deck", auth: { kind: "key" as const } }
const real = { ...taskOpDeps }
const spies: { mockRestore(): void }[] = []

afterEach(() => {
  Object.assign(taskOpDeps, real)
  for (const spy of spies.splice(0)) spy.mockRestore()
})

function twoComputersWithTheSamePath() {
  const repo = mkdtempSync(join(tmpdir(), "rove-far-base-"))
  const git = (...args: string[]) => execFileSync("git", ["-C", repo, ...args], { stdio: "pipe" })
  git("init", "-q", "-b", "feat/x")
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "never pushed")
  const cut: unknown[] = []
  spies.push(
    spyOn(RoveDaemonClient.prototype, "connect").mockResolvedValue(undefined as never),
    spyOn(RoveDaemonClient.prototype, "request").mockImplementation((async (_name: string, payload: unknown) => {
      const { verb, params } = payload as { verb: string; params: Record<string, unknown> }
      if (verb === "repo-match") return { ok: true, result: { repo: "/another/clone" } }
      if (verb === "get-task") return { ok: true, result: { task: { repo, worktreePath: "/there/wt" } } }
      cut.push([params.repo, params["base-branch"]])
      return { ok: true, result: { taskId: "NEW" } }
    }) as never),
  )
  taskOpDeps.rememberEngine = () => {}
  const api: BridgeApi = {
    async verb<T>(name: string, argv: readonly string[]): Promise<T> {
      const { "workspace-on": _, ...params } = argvToParams(name, argv)
      const answer = await forwardVerb(deck, name, params, "unused")
      if (!answer.ok) throw new BridgeError(answer.error.code, answer.error.message)
      return answer.result as T
    },
    rpc: async <T>() => ({}) as T,
  }
  return { repo, cut, api }
}

test("a branch picked from a session on another computer is not judged by this computer's folder of the same path", async () => {
  const { repo, cut, api } = twoComputersWithTheSamePath()
  const args = { repo, source: FAR, baseBranch: "feat/x", prompt: "try it" }
  const places = [{ machineOf: () => "deck" }, { codeOf: () => ({ machine: "deck", taskId: FAR }) }]
  for (const place of places) await TERMINAL_OPS["tab.forkTask"]?.run(args, { api: { ...api, ...place } })
  for (const engineThere of [true, false])
    await TASK_OPS["task.spawn"]?.run({ repo, machine: "deck", engineThere, baseBranch: "feat/x", prompt: "again" }, {
      api,
    } as never)
  expect(cut).toEqual(Array(4).fill([repo, "feat/x"]))
})

test("a folder of this computer sent to whichever computer is free keeps the check", async () => {
  const { repo, cut, api } = twoComputersWithTheSamePath()
  taskOpDeps.autoMachine = async () => "deck"
  const start = TASK_OPS["task.spawn"]?.run({ repo, machine: "auto", baseBranch: "feat/x", prompt: "go" }, {
    api,
  } as never)
  await expect(start).rejects.toMatchObject({ code: "UNPUSHED_BASE" })
  expect(cut).toEqual([])
})
