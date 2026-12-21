import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { runAutomationOnce, sweepAutomations } from "@sma1lboy/rove-daemon/daemon/automations/automation-runner.ts"
import { describe, expect, it } from "vitest"
import { HOUR, NOW, REPO, automation, fakeDeps, tempStore } from "./automation-runner-fixtures.ts"

describe("routine failures in the Inbox", () => {
  it("files one episode per ROUTINE, however many firings fail", async () => {
    const store = await tempStore()
    const { deps, episodes } = fakeDeps({
      store,
      start: async () => ({ started: false, error: "engine process never started" }),
    })
    const a = await store.create(automation())
    for (let firing = 0; firing < 10; firing += 1) {
      await runAutomationOnce(deps, store.get(a.id)!, { scheduledFor: NOW, trigger: "manual" })
    }
    expect(episodes.size).toBe(1)
    expect(episodes.get(a.id)).toMatchObject({ name: "audit ×10", status: "dispatch_failed" })
  })

  it("a precheck routine whose repo is gone records skipped_unavailable and keeps one episode", async () => {
    const store = await tempStore()
    const { deps, episodes } = fakeDeps({ store })
    const a = await store.create(
      automation({ repo: join(REPO, "no-such-dir"), precheck: { command: "true", timeoutSeconds: 5 } }),
    )
    for (let tick = 0; tick < 2; tick += 1) {
      await runAutomationOnce(deps, store.get(a.id)!, { scheduledFor: NOW, trigger: "manual" })
    }
    expect(store.runsFor(a.id).map((r) => r.status)).toEqual(["skipped_unavailable", "skipped_unavailable"])
    expect(episodes.size).toBe(1)
    expect(episodes.get(a.id)).toMatchObject({ status: "skipped_unavailable" })
  })

  it("clears the episode once the routine runs cleanly again", async () => {
    const store = await tempStore()
    const { deps, episodes } = fakeDeps({
      store,
      start: async () => ({ started: false, error: "engine process never started" }),
    })
    const a = await store.create(automation())
    await runAutomationOnce(deps as never, a, { scheduledFor: NOW, trigger: "scheduled" })
    expect(episodes.size).toBe(1)

    const healthy = fakeDeps({ store })
    const script = await store.update(a.id, { script: { command: "true", timeoutSeconds: 5 } })
    healthy.episodes.set(a.id, { name: "audit", status: "dispatch_failed", taskId: null })
    await runAutomationOnce(healthy.deps, script!, { scheduledFor: NOW, trigger: "manual" })
    expect(store.get(a.id)?.failureStreak).toBeUndefined()
    expect(healthy.episodes.size).toBe(0)
  })

  it("stays quiet for a precheck that found nothing to do", async () => {
    const store = await tempStore()
    const { deps, episodes } = fakeDeps({ store })
    await runAutomationOnce(
      deps as never,
      await store.create(automation({ precheck: { command: "false", timeoutSeconds: 5 } })),
      {
        scheduledFor: NOW,
        trigger: "scheduled",
      },
    )
    expect(episodes.size).toBe(0)
  })
})

describe("occurrences the sweep never reached", () => {
  it("records how many were passed over, and when the first was due", async () => {
    const store = await tempStore()
    const created = await store.create({
      name: "minute",
      repo: REPO,
      prompt: "p",
      schedule: "* * * * *",
      missedRunGraceMinutes: 60,
    })
    await store.update(created.id, {})
    writeFileSync(
      (store as unknown as { path: string }).path,
      JSON.stringify({
        version: 1,
        automations: [{ ...created, nextRunAt: new Date(NOW - 5 * 60_000).toISOString() }],
        runs: [],
      }),
    )
    await store.init()

    const { deps } = fakeDeps({ store })
    await sweepAutomations(deps as never)

    const runs = store.runsFor(created.id)
    const gap = runs.find((run) => run.status === "skipped_missed")
    expect(gap?.error).toBe(`5 earlier occurrences never ran (from ${new Date(NOW - 5 * 60_000).toISOString()})`)
    expect(runs.some((run) => run.status === "dispatched")).toBe(true)
  })

  it("stays silent when the sweep arrived on time", async () => {
    const store = await tempStore(() => NOW - 60_000)
    const created = await store.create({
      name: "minute",
      repo: REPO,
      prompt: "p",
      schedule: "* * * * *",
      missedRunGraceMinutes: 60,
    })
    const { deps } = fakeDeps({ store })
    await sweepAutomations(deps as never)
    expect(store.runsFor(created.id).map((run) => run.status)).toEqual(["dispatched"])
  })
})

describe("a routine resumed after a pause", () => {
  it("waits for its next occurrence instead of reporting the pause as missed runs", async () => {
    let clock = NOW - 4 * 24 * HOUR
    const store = await tempStore(() => clock)
    const created = await store.create(automation())
    await store.update(created.id, { enabled: false })
    clock = NOW - HOUR / 2
    await store.update(created.id, { enabled: true })

    const { deps, prompts } = fakeDeps({ store })
    await sweepAutomations(deps as never)
    expect(store.runsFor(created.id)).toEqual([])
    expect(prompts).toEqual([])
  })
})

it("rebuilds a standing engine that reports the wrong vendor without resuming its conversation", async () => {
  const store = await tempStore()
  const a = await store.create(automation({ vendor: "codex", persistentSession: true, sessionTaskId: "t1" }))
  const calls: string[] = []
  const { deps } = fakeDeps({
    store,
    tasks: { t1: { id: "t1", vendor: "codex", worktreePath: REPO } as never },
    deliver: async () => ({ outcome: "wrong-engine" }),
    start: async (_link, id, _prompt, options) => {
      calls.push(`${id}:${options?.newConversation}`)
      return { started: true }
    },
  })
  const runtime = {
    ...deps.runtime,
    stopTaskEngineTab: async (id: string, tab: string) => {
      calls.push(`${id}:${tab}`)
    },
  }
  expect(await runAutomationOnce({ ...deps, runtime }, a, { scheduledFor: NOW, trigger: "scheduled" })).toBe("revived")
  expect(calls).toEqual(["t1:tab-1", "t1:true"])
})
