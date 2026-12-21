import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { Orchestrator } from "@sma1lboy/rove-core/orchestrator/core.ts"
import { TaskIndexStore } from "@sma1lboy/rove-core/orchestrator/index/store.ts"
import { GitWorktreeManager } from "@sma1lboy/rove-core/orchestrator/worktree/manager.ts"
import { type Task, toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { pickPr } from "@sma1lboy/rove-daemon/daemon/pr-gh-runner"
import {
  DEFAULT_PR_STATUS_POLL_MS,
  NO_PR_BACKOFF_MS,
  NO_REMOTE_BACKOFF_MS,
  PR_FAILURE_BASE_MS,
  type PrPollSchedule,
  type PrStatusPassOptions,
  type PrViewResult,
  type PrViewRunner,
  SETTLED_BACKOFF_MS,
  isPrPollable,
  runPrStatusPass as runPrStatusPassRaw,
  startPrStatusPoller,
} from "@sma1lboy/rove-daemon/daemon/pr-status-collector"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import { daemonRuntime } from "../../src/core/daemon-runtime.ts"

const runPrStatusPass = (orchestrator: Orchestrator, options: Omit<PrStatusPassOptions, "runtime">) =>
  runPrStatusPassRaw(orchestrator, { ...options, runtime: daemonRuntime })

let tmpRoot: string
let store: TaskIndexStore
let orch: Orchestrator

beforeEach(async () => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "rove-prstatus-"))
  store = new TaskIndexStore({ homeDir: path.join(tmpRoot, "home") })
  await store.load()
  orch = new Orchestrator({ store, worktrees: new GitWorktreeManager() })
})

afterEach(() => {
  try {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  } catch {}
})

async function makeTask(opts: { worktree?: string } = {}): Promise<string> {
  const task = await orch.createTask({ repo: "/repo" })
  await store.update(task.id, { worktreePath: opts.worktree ?? `/wt/${task.id}`, branch: `rove/test-${task.id}` })
  return task.id
}

function prRunner(state: string, checkConclusion: string): PrViewRunner {
  return async (): Promise<PrViewResult> => ({
    kind: "pr",
    view: {
      number: 7,
      state,
      statusCheckRollup: [{ status: "COMPLETED", conclusion: checkConclusion }],
    },
  })
}

const emptyRunner: PrViewRunner = async () => ({ kind: "empty" })

const noJitter = (): number => 0.5

describe("pickPr", () => {
  test("an open PR wins over a merged/closed one, regardless of order", () => {
    const open = { number: 2, state: "OPEN" }
    const merged = { number: 1, state: "MERGED" }
    expect(pickPr([merged, open])).toBe(open)
    expect(pickPr([open, merged])).toBe(open)
  })
})

describe("isPrPollable", () => {
  const base: Task = {
    id: toTaskId("t1"),
    title: "x",
    repo: "/repo",
    branch: "rove/x-1",
    worktreePath: "/wt/x",
    status: "backlog",
    createdAt: "2026-06-24T00:00:00.000Z",
    updatedAt: "2026-06-24T00:00:00.000Z",
  }
  test("remote (ssh://) projects are skipped", () => {
    expect(isPrPollable({ ...base, repo: "ssh://host/repo" })).toBe(false)
  })
})

describe("runPrStatusPass", () => {
  test("writes a mapped status for an eligible task and reports it changed", async () => {
    const id = await makeTask()
    const schedule: PrPollSchedule = new Map()
    const changed = await runPrStatusPass(orch, {
      run: prRunner("OPEN", "SUCCESS"),
      now: 1_000,
      at: "2026-06-24T00:00:00.000Z",
      schedule,
      rand: noJitter,
    })
    expect(changed).toEqual([id])
    expect(orch.getTask(id)?.prStatus?.checkState).toBe("passing")
    expect(orch.getTask(id)?.prStatus?.lifecycle).toBe("open")
  })

  test("a found PR keeps updating after the branch stops matching it", async () => {
    const id = await makeTask()
    const schedule: PrPollSchedule = new Map()
    await runPrStatusPass(orch, { run: prRunner("OPEN", "IN_PROGRESS"), now: 0, at: "T0", schedule, rand: noJitter })
    schedule.clear()
    const passing = prRunner("OPEN", "SUCCESS")
    const run: PrViewRunner = async (wt, branch, pin) => (pin === 7 ? passing(wt, branch) : { kind: "empty" })
    await runPrStatusPass(orch, { run, now: 1, at: "T1", schedule, rand: noJitter })
    expect(orch.getTask(id)?.prStatus?.checkState).toBe("passing")
  })

  test("backoff: a task is not re-polled until its scheduled time", async () => {
    const id = await makeTask()
    const schedule: PrPollSchedule = new Map()
    let calls = 0
    const counting: PrViewRunner = async () => {
      calls++
      return { kind: "pr", view: { number: 7, state: "OPEN", statusCheckRollup: [{ state: "PENDING" }] } }
    }
    await runPrStatusPass(orch, { run: counting, now: 1_000, at: "t1", schedule, tickMs: 30_000, rand: noJitter })
    expect(calls).toBe(1)
    await runPrStatusPass(orch, { run: counting, now: 5_000, at: "t2", schedule, tickMs: 30_000, rand: noJitter })
    expect(calls).toBe(1)
    await runPrStatusPass(orch, { run: counting, now: 40_000, at: "t3", schedule, tickMs: 30_000, rand: noJitter })
    expect(calls).toBe(2)
    expect(id).toBeTruthy()
  })

  test("empty result keeps the last value and applies the no-PR backoff", async () => {
    const id = await makeTask()
    const schedule: PrPollSchedule = new Map()
    await runPrStatusPass(orch, { run: prRunner("OPEN", "FAILURE"), now: 0, at: "t1", schedule, rand: noJitter })
    expect(orch.getTask(id)?.prStatus?.checkState).toBe("failing")
    await runPrStatusPass(orch, { run: emptyRunner, now: 10_000_000, at: "t2", schedule, rand: noJitter })
    expect(orch.getTask(id)?.prStatus?.checkState).toBe("failing")
    expect(schedule.get(id)?.nextAllowedAt).toBe(10_000_000 + NO_PR_BACKOFF_MS)
  })

  test("a merged PR gets the long settled backoff", async () => {
    const id = await makeTask()
    const schedule: PrPollSchedule = new Map()
    await runPrStatusPass(orch, {
      run: prRunner("MERGED", "SUCCESS"),
      now: 0,
      at: "t1",
      schedule,
      tickMs: 30_000,
      rand: noJitter,
    })
    expect(orch.getTask(id)?.prStatus?.lifecycle).toBe("merged")
    expect(schedule.get(id)?.nextAllowedAt).toBe(0 + SETTLED_BACKOFF_MS)
  })

  test("forgets backoff for tasks that are no longer pollable", async () => {
    const id = await makeTask()
    const schedule: PrPollSchedule = new Map([[id, { nextAllowedAt: 0, failures: 0 }]])
    await store.update(id, { branch: "" })
    const changed = await runPrStatusPass(orch, {
      run: prRunner("OPEN", "SUCCESS"),
      now: 1_000,
      at: "t1",
      schedule,
      rand: noJitter,
    })
    expect(changed).toEqual([])
    expect(schedule.has(id)).toBe(false)
  })

  test("only an archived task without an open PR rests, and unarchiving it polls at once", async () => {
    const id = await makeTask()
    const seen: (boolean | undefined)[] = []
    const run: PrViewRunner = async (_wt, _branch, _pinned, _open, resting) => {
      seen.push(resting)
      return { kind: "empty" }
    }
    const schedule: PrPollSchedule = new Map()
    const pass = (now: number) => runPrStatusPass(orch, { run, now, at: "t", schedule, rand: noJitter })
    await store.update(id as Task["id"], { archived: true })
    await pass(0)
    await pass(1)
    expect(seen).toEqual([true])
    await store.update(id as Task["id"], { archived: false })
    await pass(2)
    await pass(3)
    expect(seen).toEqual([true, false])
  })

  test("a throwing runner does not block the other tasks", async () => {
    const boom = await makeTask({ worktree: "/wt/boom" })
    const ok = await makeTask({ worktree: "/wt/ok" })
    const schedule: PrPollSchedule = new Map()
    const changed = await runPrStatusPass(orch, {
      run: async (wt: string) => {
        if (wt === "/wt/boom") throw new Error("gh blew up")
        return { kind: "pr", view: { number: 7, state: "OPEN", statusCheckRollup: [{ state: "SUCCESS" }] } }
      },
      now: 0,
      at: "t1",
      schedule,
    })
    expect(changed).toEqual([ok])
    expect(orch.getTask(boom)?.prStatus).toBeUndefined()
    expect(orch.getTask(ok)?.prStatus?.checkState).toBe("passing")
  })

  test("a gh ERROR keeps the last status and backs off exponentially (not as 'no PR')", async () => {
    const id = await makeTask()
    const schedule: PrPollSchedule = new Map()
    await runPrStatusPass(orch, { run: prRunner("OPEN", "SUCCESS"), now: 0, at: "t1", schedule, rand: noJitter })
    expect(orch.getTask(id)?.prStatus?.checkState).toBe("passing")

    const authError: PrViewRunner = async () => ({ kind: "error", error: "auth" })
    await runPrStatusPass(orch, { run: authError, now: 10_000_000, at: "t2", schedule, rand: noJitter })
    expect(orch.getTask(id)?.prStatus?.checkState).toBe("passing")
    expect(schedule.get(id)?.failures).toBe(1)
    expect(schedule.get(id)?.nextAllowedAt).toBe(10_000_000 + PR_FAILURE_BASE_MS)

    const due = schedule.get(id)?.nextAllowedAt ?? 0
    await runPrStatusPass(orch, { run: authError, now: due, at: "t3", schedule, rand: noJitter })
    expect(schedule.get(id)?.failures).toBe(2)
    expect(schedule.get(id)?.nextAllowedAt).toBe(due + PR_FAILURE_BASE_MS * 2)
  })

  test("a success after failures resets the backoff streak", async () => {
    const id = await makeTask()
    const schedule: PrPollSchedule = new Map()
    const netError: PrViewRunner = async () => ({ kind: "error", error: "network" })
    await runPrStatusPass(orch, { run: netError, now: 0, at: "t1", schedule, rand: noJitter })
    expect(schedule.get(id)?.failures).toBe(1)
    const due = schedule.get(id)?.nextAllowedAt ?? 0
    await runPrStatusPass(orch, { run: prRunner("OPEN", "SUCCESS"), now: due, at: "t2", schedule, rand: noJitter })
    expect(schedule.get(id)?.failures).toBe(0)
    expect(schedule.get(id)?.nextAllowedAt).toBe(due + DEFAULT_PR_STATUS_POLL_MS)
  })

  test("no-remote settles to the long idle cadence with no failure streak", async () => {
    const id = await makeTask()
    const schedule: PrPollSchedule = new Map()
    const noRemote: PrViewRunner = async () => ({ kind: "error", error: "no-remote" })
    await runPrStatusPass(orch, { run: noRemote, now: 1_000, at: "t1", schedule, rand: noJitter })
    expect(schedule.get(id)?.failures).toBe(0)
    expect(schedule.get(id)?.nextAllowedAt).toBe(1_000 + NO_REMOTE_BACKOFF_MS)
    expect(orch.getTask(id)?.prStatus).toBeUndefined()
  })
})

describe("startPrStatusPoller consumer gate", () => {
  async function tickOnce(stop: () => void): Promise<void> {
    await vi.advanceTimersByTimeAsync(DEFAULT_PR_STATUS_POLL_MS)
    await vi.waitFor(() => {})
    stop()
  }

  function countingRunner(): { runs: () => number; run: PrViewRunner } {
    let n = 0
    return {
      runs: () => n,
      run: async () => {
        n++
        return { kind: "empty" }
      },
    }
  }

  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  test("polls for a WORKING AGENT with no gui attached — the unattended-run case", async () => {
    await makeTask()
    const { runs, run } = countingRunner()
    const stop = startPrStatusPoller(
      orch,
      daemonRuntime,
      DEFAULT_PR_STATUS_POLL_MS,
      () => false,
      run,
      () => true,
    )
    await tickOnce(stop)
    expect(runs()).toBeGreaterThan(0)
  })

  test("still polls nobody when there is neither a subscriber nor a live engine", async () => {
    await makeTask()
    const { runs, run } = countingRunner()
    const stop = startPrStatusPoller(
      orch,
      daemonRuntime,
      DEFAULT_PR_STATUS_POLL_MS,
      () => false,
      run,
      () => false,
    )
    await tickOnce(stop)
    expect(runs()).toBe(0)
  })
})

describe("startPrStatusPoller user refresh cadence", () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  async function startWith(refresh: () => number | undefined) {
    await makeTask()
    let n = 0
    const run: PrViewRunner = async () => {
      n++
      return { kind: "pr", view: { number: 7, state: "OPEN", statusCheckRollup: [] } }
    }
    const stop = startPrStatusPoller(
      orch,
      daemonRuntime,
      DEFAULT_PR_STATUS_POLL_MS,
      undefined,
      run,
      undefined,
      undefined,
      refresh,
    )
    return { runs: () => n, stop }
  }

  test("a slower cadence re-reads an open PR less often than the default", async () => {
    const { runs, stop } = await startWith(() => 300_000)
    await vi.advanceTimersByTimeAsync(DEFAULT_PR_STATUS_POLL_MS * 4)
    await stop()
    expect(runs()).toBe(1)
  })

  test("0 pauses background refresh, and clearing it resumes without a restart", async () => {
    let setting: number | undefined = 0
    const { runs, stop } = await startWith(() => setting)
    await vi.advanceTimersByTimeAsync(DEFAULT_PR_STATUS_POLL_MS * 3)
    expect(runs()).toBe(0)
    setting = undefined
    await vi.advanceTimersByTimeAsync(DEFAULT_PR_STATUS_POLL_MS)
    await stop()
    expect(runs()).toBe(1)
  })
})

describe("stale marker (prStatus.lastError)", () => {
  const errorRunner: PrViewRunner = async () => ({ kind: "error", error: "missing-binary" })

  test("a failed poll keeps the last chip value and records why it is stale", async () => {
    const id = await makeTask()
    const schedule: PrPollSchedule = new Map()
    await runPrStatusPass(orch, { run: prRunner("OPEN", "SUCCESS"), now: 0, at: "T0", schedule, rand: noJitter })
    expect(orch.getTask(id)?.prStatus?.checkState).toBe("passing")

    schedule.clear()
    const changed = await runPrStatusPass(orch, { run: errorRunner, now: 1, at: "T1", schedule, rand: noJitter })

    const after = orch.getTask(id)?.prStatus
    expect(after?.checkState).toBe("passing")
    expect(after?.lastError).toBe("missing-binary")
    expect(changed).toContain(id)
  })

  test("a repeated failure does not re-persist — the outage must not churn a write per tick", async () => {
    const id = await makeTask()
    const schedule: PrPollSchedule = new Map()
    await runPrStatusPass(orch, { run: prRunner("OPEN", "SUCCESS"), now: 0, at: "T0", schedule, rand: noJitter })
    schedule.clear()
    await runPrStatusPass(orch, { run: errorRunner, now: 1, at: "T1", schedule, rand: noJitter })
    schedule.clear()
    const changed = await runPrStatusPass(orch, { run: errorRunner, now: 2, at: "T2", schedule, rand: noJitter })
    expect(changed).toEqual([])
    expect(orch.getTask(id)?.prStatus?.lastError).toBe("missing-binary")
  })

  test("a poll that reaches the provider clears the marker, even when the PR is unchanged", async () => {
    const id = await makeTask()
    const schedule: PrPollSchedule = new Map()
    await runPrStatusPass(orch, { run: prRunner("OPEN", "SUCCESS"), now: 0, at: "T0", schedule, rand: noJitter })
    schedule.clear()
    await runPrStatusPass(orch, { run: errorRunner, now: 1, at: "T1", schedule, rand: noJitter })
    expect(orch.getTask(id)?.prStatus?.lastError).toBe("missing-binary")

    schedule.clear()
    const changed = await runPrStatusPass(orch, {
      run: prRunner("OPEN", "SUCCESS"),
      now: 2,
      at: "T2",
      schedule,
      rand: noJitter,
    })
    expect(orch.getTask(id)?.prStatus?.lastError).toBeUndefined()
    expect(changed).toContain(id)
  })

  test("`gh` answering 'no PR yet' clears the marker too — reaching the provider is what counts", async () => {
    const id = await makeTask()
    const schedule: PrPollSchedule = new Map()
    await runPrStatusPass(orch, { run: prRunner("OPEN", "SUCCESS"), now: 0, at: "T0", schedule, rand: noJitter })
    schedule.clear()
    await runPrStatusPass(orch, { run: errorRunner, now: 1, at: "T1", schedule, rand: noJitter })
    schedule.clear()
    await runPrStatusPass(orch, { run: emptyRunner, now: 2, at: "T2", schedule, rand: noJitter })
    expect(orch.getTask(id)?.prStatus?.lastError).toBeUndefined()
    expect(orch.getTask(id)?.prStatus?.checkState).toBe("passing")
  })
})

describe("a multi-repo task", () => {
  async function makeTwoRepoTask(): Promise<string> {
    const id = await makeTask({ worktree: "/wt/primary" })
    await store.update(id, {
      extraRepos: [{ name: "api", repo: "/api", branch: "rove/api-branch", worktreePath: "/wt/api" }],
    })
    return id
  }

  function perRepoRunner(byPath: Record<string, PrViewRunner>, polled: Array<[string, string]> = []): PrViewRunner {
    return async (worktreePath, branch) => {
      polled.push([worktreePath, branch])
      const run = byPath[worktreePath]
      return run ? run(worktreePath, branch) : { kind: "empty" }
    }
  }

  test("writes the primary and the extra independently, each polled in its own worktree on its own branch", async () => {
    const id = await makeTwoRepoTask()
    const polled: Array<[string, string]> = []
    const changed = await runPrStatusPass(orch, {
      run: perRepoRunner(
        { "/wt/primary": prRunner("OPEN", "SUCCESS"), "/wt/api": prRunner("OPEN", "FAILURE") },
        polled,
      ),
      now: 0,
      at: "t1",
      schedule: new Map(),
      rand: noJitter,
    })
    expect(changed).toEqual([id])
    expect(polled.sort()).toEqual([
      ["/wt/api", "rove/api-branch"],
      ["/wt/primary", `rove/test-${id}`],
    ])
    const task = orch.getTask(id)
    expect(task?.prStatus?.checkState).toBe("passing")
    expect(task?.extraRepos?.[0]?.prStatus?.checkState).toBe("failing")
  })

  test("each repo keeps its own backoff: a settled extra stays quiet while the primary is re-polled", async () => {
    const id = await makeTwoRepoTask()
    const schedule: PrPollSchedule = new Map()
    const polled: Array<[string, string]> = []
    const run = perRepoRunner(
      { "/wt/primary": prRunner("OPEN", "PENDING"), "/wt/api": prRunner("MERGED", "SUCCESS") },
      polled,
    )
    const pass = (now: number) => runPrStatusPass(orch, { run, now, at: "t", schedule, tickMs: 30_000, rand: noJitter })
    await pass(0)
    expect(schedule.get(id)?.nextAllowedAt).toBe(30_000)
    expect(schedule.get(`${id}::api`)?.nextAllowedAt).toBe(SETTLED_BACKOFF_MS)
    polled.length = 0
    await pass(40_000)
    expect(polled.map(([p]) => p)).toEqual(["/wt/primary"])
  })

  test("a failing gh on the extra marks only the extra's own status stale", async () => {
    const id = await makeTwoRepoTask()
    const ok = prRunner("OPEN", "SUCCESS")
    await runPrStatusPass(orch, {
      run: perRepoRunner({ "/wt/primary": ok, "/wt/api": ok }),
      now: 0,
      at: "t0",
      schedule: new Map(),
      rand: noJitter,
    })
    await runPrStatusPass(orch, {
      run: perRepoRunner({ "/wt/primary": ok, "/wt/api": async () => ({ kind: "error", error: "network" }) }),
      now: 1,
      at: "t1",
      schedule: new Map(),
      rand: noJitter,
    })
    const task = orch.getTask(id)
    expect(task?.extraRepos?.[0]?.prStatus?.lastError).toBe("network")
    expect(task?.extraRepos?.[0]?.prStatus?.checkState).toBe("passing")
    expect(task?.prStatus?.lastError).toBeUndefined()
  })

  test("drops the schedule entry of a removed extra and of a deleted task", async () => {
    const id = await makeTwoRepoTask()
    const schedule: PrPollSchedule = new Map([
      [id, { nextAllowedAt: 0, failures: 0 }],
      [`${id}::api`, { nextAllowedAt: 0, failures: 0 }],
      ["gone::api", { nextAllowedAt: 0, failures: 0 }],
    ])
    await store.update(id, { extraRepos: [] })
    await runPrStatusPass(orch, { run: emptyRunner, now: 1, at: "t", schedule, rand: noJitter })
    expect([...schedule.keys()].sort()).toEqual([id])
  })
})
