import { execFileSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { writeFile } from "node:fs/promises"
import { join } from "node:path"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { defaultDaemonPidPath, defaultDaemonSocketPath } from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"
import { isProcessAlive } from "@sma1lboy/rove-daemon/daemon/infra/process-alive.ts"
import { runningDaemonPid } from "@sma1lboy/rove-daemon/daemon/runtime/lifecycle.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { type BehaviorEnv, makeBehaviorEnv, makeScratchRepo, runRove } from "./harness.ts"

interface Step {
  readonly taskId?: string
  readonly status: string
}

interface Run {
  readonly runId: string
  readonly status: string
  readonly reason?: string
  readonly result?: unknown
  readonly logs?: readonly string[]
  readonly steps?: readonly Step[]
}

const TWO_ROUNDS = `
  const heads = []
  for (const round of [1, 2]) {
    const draft = await wait(agent({ engine: "claude" }, { tree: "draft", mode: "write", prompt: "Write round " + round }))
    heads.push(draft.head)
  }
  return { heads }
`

const ENGINE = `#!/bin/sh
[ -n "$ROVE_TASK_ID" ] || exit 0
hear() { printf '%s\\n' "$1" >> "$HOME/heard-$ROVE_TASK_ID.log"; }
first=
for first in "$@"; do :; done
hear "$first"
echo "fake-claude ready"
while :; do
  printf '\\342\\235\\257\\n'
  if read -r line; then hear "$line"; else sleep 600; fi
done
`

describe("a workflow when its daemon is killed (behavior)", () => {
  let env: BehaviorEnv
  let repo: string

  beforeEach(async () => {
    env = await makeBehaviorEnv()
    await writeFile(join(env.bin, "claude"), ENGINE)
    repo = await makeScratchRepo(env)
  }, 30_000)
  afterEach(async () => {
    await env.dispose()
  })

  const patience = { timeout: 60_000, interval: 250 }

  function api<T>(...args: string[]): T {
    const result = runRove(["api", ...args], env)
    expect(result.code, `${args[0]}: ${result.stderr}`).toBe(0)
    return JSON.parse(result.stdout) as T
  }

  const status = (id: string): Run => api<Run>("workflow-status", "--run", id)

  const daemonPid = async (): Promise<number> => {
    const pid = await runningDaemonPid(defaultDaemonSocketPath(env.home), defaultDaemonPidPath(env.home), env.home)
    if (pid === null) throw new Error("the fixture daemon is not running")
    return pid
  }

  async function killDaemon(): Promise<void> {
    const pid = await daemonPid()
    process.kill(pid, "SIGKILL")
    await vi.waitFor(() => expect(isProcessAlive(pid)).toBe(false), patience)
  }

  const deliveriesOf = (taskId: string) =>
    api<{ deliveries: { id: string; status: string }[] }>("deliveries", "--task-id", taskId).deliveries

  const heard = (taskId: string): string => {
    const file = join(env.home, `heard-${taskId}.log`)
    return existsSync(file) ? readFileSync(file, "utf8") : ""
  }

  const sessionOf = (id: string, round: number): Promise<string> =>
    vi.waitFor(() => {
      const step = status(id).steps?.[round - 1]
      expect(step?.status).toBe("running")
      const taskId = step?.taskId ?? ""
      expect(heard(taskId)).toContain(`Write round ${round}`)
      return taskId
    }, patience)

  function finishRound(taskId: string, round: number): string {
    const { task } = api<{ task: { worktreePath: string } }>("get-task", "--task-id", taskId)
    const git = (...args: string[]) =>
      execFileSync("git", ["-C", task.worktreePath, ...args], { env: env.env, encoding: "utf8" }).trim()
    git("commit", "-q", "--allow-empty", "-m", `round ${round}`)
    const [delivery] = deliveriesOf(taskId)
    api("report", "--delivery", delivery?.id ?? "", "--outcome", "done", "--summary", `round ${round} written`)
    return git("rev-parse", "HEAD")
  }

  it("goes on with the delivered second round, sends nothing twice, and reports the end once", async () => {
    const caller = api<{ taskId: string }>("add", "--repo", repo, "--prompt", "wait for the workflow").taskId
    await vi.waitFor(() => expect(heard(caller)).toContain("wait for the workflow"), patience)
    const client = new RoveDaemonClient(defaultDaemonSocketPath(env.home))
    const { runId } = await client
      .request<Run>("workflow.run", {
        script: TWO_ROUNDS,
        repo,
        cwd: repo,
        origin: { taskId: caller, tabId: "tab-1" },
      })
      .finally(() => client.close())

    const first = await sessionOf(runId, 1)
    const heads = [finishRound(first, 1)]
    const second = await sessionOf(runId, 2)
    expect(second).not.toBe(first)

    await killDaemon()
    await vi.waitFor(() => expect(status(runId).status).toBe("running"), patience)
    heads.push(finishRound(second, 2))

    const done = await vi.waitFor(() => {
      const run = status(runId)
      expect(run.status, run.reason).toBe("done")
      return run
    }, patience)
    expect(done.result).toEqual({ heads })
    expect(done.steps?.map((step) => step.taskId)).toEqual([first, second])

    const { tasks } = api<{ tasks: { id: string; groupId?: string }[] }>("list", "--fields", "id,groupId")
    expect(tasks.filter((task) => task.groupId?.startsWith(`workflow:${runId}:`)).map((task) => task.id)).toHaveLength(
      2,
    )
    expect([first, second].map((taskId) => deliveriesOf(taskId).length)).toEqual([1, 1])
    expect(heard(second).match(/Write round 2/g)).toHaveLength(1)
    await vi.waitFor(() => expect(heard(caller)).toContain(`[ROVE WORKFLOW] ${runId} done`), patience)
    expect(heard(caller).split(`[ROVE WORKFLOW] ${runId}`)).toHaveLength(2)
  }, 240_000)

  it("takes a script stuck in a synchronous loop down with the daemon", async () => {
    const file = join(env.home, "spin.js")
    await writeFile(
      file,
      "log(String(process.pid)); await new Promise((resolve) => setTimeout(resolve, 0)); for (;;) {}\n",
    )
    const { runId } = api<Run>("workflow-run", "--file", file, "--repo", repo)
    const pid = await vi.waitFor(() => {
      const [first] = status(runId).logs ?? []
      expect(first).toBeDefined()
      return Number(first)
    }, patience)
    expect(isProcessAlive(pid)).toBe(true)
    await killDaemon()
    await vi.waitFor(() => expect(isProcessAlive(pid)).toBe(false), patience)
  }, 120_000)
})
