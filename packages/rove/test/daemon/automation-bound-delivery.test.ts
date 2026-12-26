import { existsSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { dispatchAutomation } from "@sma1lboy/rove-daemon/daemon/automations/automation-dispatch.ts"
import {
  runAutomationOnce,
  startAutomationRunner,
  sweepAutomations,
} from "@sma1lboy/rove-daemon/daemon/automations/automation-runner.ts"
import { AutomationsStore } from "@sma1lboy/rove-daemon/daemon/automations/automations-store.ts"
import type { DaemonTask } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import { describe, expect, it, vi } from "vitest"
import { NOW, REPO, automation, fakeDeps } from "./automation-runner-fixtures.ts"

const TARGET = { kind: "existing-tab", taskId: "existing", tabId: "tab-2" } as const
const TASK = {
  id: TARGET.taskId,
  title: "Existing conversation",
  repo: REPO,
  worktreePath: REPO,
  kind: "dir",
  status: "backlog",
  branch: "main",
  createdAt: new Date(NOW).toISOString(),
  updatedAt: new Date(NOW).toISOString(),
} satisfies DaemonTask

async function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "rove-routine-bound-"))
  const path = join(dir, "automations.json")
  let clock = NOW - 60_000
  const store = new AutomationsStore(path, () => clock)
  await store.init()
  const routine = await store.create({ ...automation(), target: TARGET, schedule: "* * * * *" })
  clock = NOW
  const deliverTab = vi.fn(async (target: { tabId: string }) => ({
    outcome: "delivered" as const,
    tabId: target.tabId,
  }))
  const fake = fakeDeps({ store, tasks: { [TASK.id]: TASK }, deliverTab })
  return { dir, path, store, routine, deliverTab, ...fake }
}

describe("existing-tab routine delivery", () => {
  it("an edit after claiming but before starting the run cancels the stale prompt", async () => {
    const f = await fixture()
    const claimed = await f.store.advanceNextRun(f.routine.id, NOW, f.routine.nextRunAt)
    expect(claimed).not.toBeNull()
    await f.store.update(f.routine.id, { prompt: "replacement" })
    expect(await runAutomationOnce(f.deps, claimed!, { trigger: "scheduled", scheduledFor: NOW })).toBe(
      "skipped_cancelled",
    )
    expect(f.deliverTab).not.toHaveBeenCalled()
  })

  it("concurrent sweeps claim one occurrence; restart retains the target without replay", async () => {
    const f = await fixture()
    await Promise.all([sweepAutomations(f.deps), sweepAutomations(f.deps), sweepAutomations(f.deps)])
    expect(f.deliverTab).toHaveBeenCalledTimes(1)
    expect(f.deliverTab).toHaveBeenCalledWith(
      expect.objectContaining({ id: TASK.id, tabId: "tab-2" }),
      expect.stringContaining(`report --delivery ${f.store.runsFor(f.routine.id)[0]?.deliveryId} `),
    )
    expect(f.created).toEqual([])
    expect(f.prompts).toEqual([])
    expect(f.delivered).toEqual([])
    const reboot = new AutomationsStore(f.path, () => NOW)
    await reboot.init()
    expect(reboot.get(f.routine.id)?.target).toEqual(TARGET)
    expect(reboot.runsFor(f.routine.id)).toEqual([
      expect.objectContaining({ status: "dispatched", taskId: TASK.id, tabId: "tab-2" }),
    ])
    await sweepAutomations({ ...f.deps, store: reboot })
    expect(f.deliverTab).toHaveBeenCalledTimes(1)
  })

  it.each(["missing", "deleting", "repo-mismatch"])(
    "%s task never creates, revives or selects another target",
    async (state) => {
      const f = await fixture()
      const task =
        state === "missing"
          ? undefined
          : state === "repo-mismatch"
            ? { ...TASK, repo: tmpdir() }
            : { ...TASK, deletion: { requestedAt: "now" } }
      const outcome = await dispatchAutomation(
        { ...f.deps, orch: { ...f.deps.orch, getTask: () => task as DaemonTask | undefined }, link: () => f.deps.link },
        f.routine,
      )
      expect(outcome.status).toBe("skipped_unavailable")
      expect(f.deliverTab).not.toHaveBeenCalled()
      expect(f.created).toEqual([])
      expect(f.prompts).toEqual([])
    },
  )

  it.each(["no-session", "no-engine"] as const)(
    "%s records failure with exact tab and never revives",
    async (outcome) => {
      const f = await fixture()
      const runtime = {
        ...f.deps.runtime,
        deliverPromptToLiveEngineTabDetailed: async () => ({ outcome, tabId: TARGET.tabId }),
      }
      expect(await runAutomationOnce({ ...f.deps, runtime }, f.routine, { trigger: "manual", scheduledFor: NOW })).toBe(
        "dispatch_failed",
      )
      expect(f.store.runsFor(f.routine.id)[0]).toMatchObject({
        taskId: TASK.id,
        tabId: TARGET.tabId,
        status: "dispatch_failed",
      })
      expect(f.created).toEqual([])
      expect(f.prompts).toEqual([])
    },
  )

  it("starts a bot that is not running before handing it the routine, and says why when it cannot", async () => {
    const f = await fixture()
    const order: string[] = []
    const run = async (task: DaemonTask, wakeBot: () => Promise<boolean>) =>
      await dispatchAutomation(
        {
          ...f.deps,
          orch: { ...f.deps.orch, getTask: () => task },
          link: () => f.deps.link,
          runnability: {
            check: (_task, _tab, ignore) =>
              order.includes("wake") && !ignore?.includes("engine-dead")
                ? { run: false, reason: "engine-dead" }
                : { run: true },
            freshQuota: () => undefined,
          },
          runtime: {
            ...f.deps.runtime,
            wakeBot,
            deliverPromptToLiveEngineTabDetailed: async ({ tabId }) => {
              order.push("deliver")
              return { outcome: "delivered", tabId }
            },
          },
        },
        f.routine,
      )
    const wake = async () => {
      order.push("wake")
      return true
    }
    expect((await run(TASK, wake)).status).toBe("dispatched")
    expect(order.splice(0)).toEqual(["deliver"])
    const bot = { ...TASK, connector: "bot" }
    expect((await run(bot, wake)).status).toBe("dispatched")
    expect(order.splice(0)).toEqual(["wake", "deliver"])
    expect(await run(bot, () => Promise.reject(new Error("the engine is not installed")))).toMatchObject({
      status: "dispatch_failed",
      error: "the bot did not start: the engine is not installed",
    })
    expect(order).toEqual([])
  })

  it.each(["disable", "edit", "stop"])("%s after precheck began prevents delivery", async (action) => {
    const f = await fixture()
    const entered = join(f.dir, "entered")
    const release = join(f.dir, "release")
    const routine = await f.store.update(f.routine.id, {
      precheck: { command: `touch '${entered}'; while [ ! -f '${release}' ]; do sleep 0.01; done`, timeoutSeconds: 5 },
    })
    expect(routine).not.toBeNull()
    const stopped = action === "stop" ? startAutomationRunner(f.deps, 5) : undefined
    const running = stopped ? undefined : sweepAutomations(f.deps)
    try {
      await vi.waitFor(() => expect(existsSync(entered)).toBe(true), { timeout: 15_000, interval: 50 })
      const stopping = stopped?.()
      if (action === "disable") await f.store.update(f.routine.id, { enabled: false })
      if (action === "edit") await f.store.update(f.routine.id, { prompt: "replacement" })
      writeFileSync(release, "go")
      await (stopping ?? running)
    } finally {
      writeFileSync(release, "go")
    }
    expect(f.deliverTab).not.toHaveBeenCalled()
    expect(f.store.runsFor(f.routine.id)[0]?.status).toBe("skipped_cancelled")
  })

  it("a daemon stop ends a precheck at once, and the scheduled run starts again on the next daemon", async () => {
    const f = await fixture()
    const entered = join(f.dir, "entered")
    await f.store.update(f.routine.id, {
      precheck: { command: `[ -f '${entered}' ] || { touch '${entered}'; sleep 60; }`, timeoutSeconds: 120 },
    })
    const stop = new AbortController()
    const sweep = sweepAutomations({ ...f.deps, stopping: stop.signal })
    await vi.waitFor(() => expect(existsSync(entered)).toBe(true), { timeout: 15_000, interval: 50 })
    stop.abort()
    await sweep
    expect(f.deliverTab).not.toHaveBeenCalled()
    expect(f.store.runsFor(f.routine.id)).toMatchObject([
      { status: "skipped_cancelled", error: expect.stringMatching(/cut off.*starts again/) },
    ])

    const restarted = new AutomationsStore(f.path, () => NOW)
    await restarted.init()
    await sweepAutomations({ ...f.deps, store: restarted })
    expect(f.deliverTab).toHaveBeenCalledTimes(1)
    await sweepAutomations({ ...f.deps, store: restarted })
    expect(f.deliverTab).toHaveBeenCalledTimes(1)
  })

  it("a daemon stop records a half-run script as failed, not as a skip", async () => {
    const f = await fixture()
    const entered = join(f.dir, "entered")
    const routine = await f.store.update(f.routine.id, {
      script: { command: `touch '${entered}'; sleep 60`, timeoutSeconds: 120 },
    })
    const stop = new AbortController()
    const run = runAutomationOnce({ ...f.deps, stopping: stop.signal }, routine!, {
      trigger: "manual",
      scheduledFor: NOW,
    })
    await vi.waitFor(() => expect(existsSync(entered)).toBe(true), { timeout: 15_000, interval: 50 })
    stop.abort()
    expect(await run).toBe("script_failed")
    expect(f.store.runsFor(f.routine.id)[0]?.error).toContain("cut off")
  })

  it("a delivery still hanging when the daemon exits is recorded once, as failed", async () => {
    const f = await fixture()
    const { promise: entered, resolve: onEntered } = Promise.withResolvers<void>()
    const { promise: delivery, resolve: deliver } = Promise.withResolvers<void>()
    const runtime = {
      ...f.deps.runtime,
      deliverPromptToLiveEngineTabDetailed: async (target: { tabId: string }) => {
        onEntered()
        await delivery
        return { outcome: "delivered" as const, tabId: target.tabId }
      },
    }
    const run = runAutomationOnce({ ...f.deps, runtime }, f.routine, { trigger: "manual", scheduledFor: NOW })
    await entered
    await f.store.cutOffOpenRuns()
    deliver()
    await run
    expect(f.store.runsFor(f.routine.id)).toMatchObject([
      { status: "dispatch_failed", error: expect.stringContaining("cut off") },
    ])
  })

  it("a claimed occurrence is not replayed if the process dies before delivering", async () => {
    const f = await fixture()
    await f.store.advanceNextRun(f.routine.id, NOW, f.routine.nextRunAt)
    const restarted = new AutomationsStore(f.path, () => NOW)
    await restarted.init()
    await sweepAutomations({ ...f.deps, store: restarted })
    expect(f.deliverTab).not.toHaveBeenCalled()
    expect(restarted.runsFor(f.routine.id)).toEqual([])
  })
})
