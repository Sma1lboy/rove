import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  dueAutomations,
  resolveDueOccurrence,
  runAutomationOnce,
  sweepAutomations,
} from "@sma1lboy/rove-daemon/daemon/automations/automation-runner.ts"
import { AutomationsStore } from "@sma1lboy/rove-daemon/daemon/automations/automations-store.ts"
import { describe, expect, it } from "vitest"
import { HOUR, NOW, REPO, automation, fakeDeps, tempStore } from "./automation-runner-fixtures.ts"

describe("dueAutomations", () => {
  it("selects only enabled schedules whose time has arrived", () => {
    const list = [
      automation({ id: "due" }),
      automation({ id: "future", nextRunAt: new Date(NOW + HOUR).toISOString() }),
      automation({ id: "disabled", enabled: false }),
      automation({ id: "bad-date", nextRunAt: "not-a-date" }),
    ]
    expect(dueAutomations(list, NOW).map((a) => a.id)).toEqual(["due"])
  })
})

describe("resolveDueOccurrence", () => {
  it("marks an occurrence past the grace window as missed", () => {
    const found = resolveDueOccurrence(automation({ missedRunGraceMinutes: 30 }), NOW)
    expect(found?.missed).toBe(true)
  })

  it("will not claim occurrences from before the automation existed", () => {
    const fresh = automation({ createdAt: new Date(NOW - 30 * 60_000).toISOString() })
    expect(resolveDueOccurrence(fresh, NOW)).toBeNull()
  })

  it("a zero grace still runs an occurrence discovered on the next tick", () => {
    const zero = automation({
      schedule: "*/5 * * * *",
      missedRunGraceMinutes: 0,
      createdAt: new Date(0).toISOString(),
    })
    const scheduled = new Date(2026, 6, 31, 10, 5, 0).getTime()
    const out = resolveDueOccurrence(zero, scheduled + 30_000)
    expect(out?.scheduledFor).toBe(scheduled)
    expect(out?.missed).toBe(false)
  })

  it("still calls a genuinely late occurrence missed with a zero grace", () => {
    const zero = automation({ missedRunGraceMinutes: 0 })
    const scheduled = new Date(2026, 6, 31, 9, 0, 0).getTime()
    expect(resolveDueOccurrence(zero, scheduled + 10 * 60_000)?.missed).toBe(true)
    expect(resolveDueOccurrence(zero, scheduled + 30_000)?.missed).toBe(false)
  })

  it("returns the single most recent occurrence after a long outage", () => {
    const found = resolveDueOccurrence(automation(), NOW + 3 * 24 * HOUR)
    expect(found?.scheduledFor).toBe(new Date(2026, 7, 3, 9, 0).getTime())
  })
})

describe("runAutomationOnce", () => {
  it("creates a task and starts its engine with the prompt", async () => {
    const store = await tempStore()
    const { deps, created, prompts } = fakeDeps({ store })
    const a = await store.create(automation())

    const status = await runAutomationOnce(deps, a, { scheduledFor: NOW, trigger: "scheduled" })

    expect(status).toBe("dispatched")
    expect(created).toEqual([{ repo: REPO, title: "audit", routine: { automationId: a.id } }])
    const run = store.runsFor(a.id)[0]
    expect(run).toMatchObject({ status: "dispatched", taskId: "task-1" })
    expect(run?.deliveryId).toBe("d-1")
    expect(prompts).toEqual([
      `[ROVE ROUTINE] "audit" run #1 — when done, report with: rove api report --delivery d-1 --outcome done|partial|blocked|failed --summary … [--evidence …]… [--next …] (only if something happened or you are blocked)\n\nrun the audit`,
    ])
  })

  it("launches each run's task on the routine's pinned model and effort", async () => {
    const store = await tempStore()
    const { deps, created } = fakeDeps({ store })
    const a = await store.create(automation({ vendor: "codex", model: "gpt-5.5", modelEffort: "high" }))

    await runAutomationOnce(deps, a, { scheduledFor: NOW, trigger: "scheduled" })

    expect(created).toEqual([
      {
        repo: REPO,
        title: "audit",
        vendor: "codex",
        model: "gpt-5.5",
        modelEffort: "high",
        routine: { automationId: a.id },
      },
    ])
  })

  it("skips without creating a task when the precheck fails", async () => {
    const store = await tempStore()
    const { deps, created } = fakeDeps({ store })
    const a = await store.create(automation({ precheck: { command: "exit 1", timeoutSeconds: 10 } }))

    const status = await runAutomationOnce(deps, a, { scheduledFor: NOW, trigger: "scheduled" })

    expect(status).toBe("skipped_precheck")
    expect(created).toEqual([])
    expect(store.runsFor(a.id)[0]?.precheckResult?.exitCode).toBe(1)
  })

  it("runs a script routine with no task or engine; stdout is the response, a bad exit needs a human", async () => {
    const store = await tempStore()
    const { deps, created, prompts } = fakeDeps({ store })
    const ok = await store.create(
      automation({ prompt: "", script: { command: "echo removed 3 worktrees", timeoutSeconds: 10 } }),
    )
    const bad = await store.create(
      automation({ prompt: "", script: { command: "echo partial; echo boom >&2; exit 2", timeoutSeconds: 10 } }),
    )

    expect(await runAutomationOnce(deps, ok, { scheduledFor: NOW, trigger: "scheduled" })).toBe("ran")
    expect(await runAutomationOnce(deps, bad, { scheduledFor: NOW, trigger: "scheduled" })).toBe("script_failed")

    expect(created).toEqual([])
    expect(prompts).toEqual([])
    expect(store.runsFor(ok.id)[0]?.response?.text).toBe("removed 3 worktrees")
    const failed = store.runsFor(bad.id)[0]
    expect(failed?.response?.text).toBe("partial")
    expect(failed?.error).toMatch(/^script exited 2: [\s\S]*boom/)
  })

  it("records a script that exits 3, as a skipped send --if-runnable does, as skipped with the verdict it printed", async () => {
    const store = await tempStore()
    const { deps } = fakeDeps({ store })
    const verdict = JSON.stringify({ taskId: "T1", skipped: { run: false, reason: "busy" } })
    const a = await store.create(
      automation({ prompt: "", script: { command: `echo '${verdict}'; exit 3`, timeoutSeconds: 10 } }),
    )

    expect(await runAutomationOnce(deps, a, { scheduledFor: NOW, trigger: "manual" })).toBe("skipped_blocked")
    expect(store.runsFor(a.id)[0]).toMatchObject({ blocked: { reason: "busy" }, error: "skipped: busy" })
  })

  it.each([
    ["text and then a verdict", `echo looking; echo '{"run":false,"reason":"busy"}'`, "skipped_blocked"],
    ["text only", "echo nothing to do", "skipped_blocked"],
    ["a rove api result with failed items", `echo '{"count":2,"failures":1,"results":[]}'`, "script_failed"],
    ["such a result, cut because it is long", `echo '"status":"failed"}]}'`, "script_failed"],
  ])("a script that exits 3 after %s", async (_name, command, status) => {
    const store = await tempStore()
    const { deps } = fakeDeps({ store })
    const a = await store.create(
      automation({ prompt: "", script: { command: `${command}; exit 3`, timeoutSeconds: 10 } }),
    )
    expect(await runAutomationOnce(deps, a, { scheduledFor: NOW, trigger: "manual" })).toBe(status)
  })

  it("ignores the precheck on a manual trigger", async () => {
    const store = await tempStore()
    const { deps, created } = fakeDeps({ store })
    const a = await store.create(automation({ precheck: { command: "exit 1", timeoutSeconds: 10 } }))

    expect(await runAutomationOnce(deps, a, { scheduledFor: NOW, trigger: "manual" })).toBe("dispatched")
    expect(created).toHaveLength(1)
  })

  it("records skipped_unavailable when the repo is gone", async () => {
    const store = await tempStore()
    const { deps } = fakeDeps({
      store,
      createTask: async () => {
        throw new Error("repo not found")
      },
    })
    const a = await store.create(automation())

    expect(await runAutomationOnce(deps, a, { scheduledFor: NOW, trigger: "scheduled" })).toBe("skipped_unavailable")
    expect(store.runsFor(a.id)[0]?.error).toMatch(/repo not found/)
  })

  it("records dispatch_failed but keeps the task id when the engine will not start", async () => {
    const store = await tempStore()
    const { deps } = fakeDeps({
      store,
      start: async () => ({
        started: false,
        error: "engine process never started; last session output: command not found",
      }),
    })
    const a = await store.create(automation())

    expect(await runAutomationOnce(deps, a, { scheduledFor: NOW, trigger: "scheduled" })).toBe("dispatch_failed")
    expect(store.runsFor(a.id)[0]).toMatchObject({ status: "dispatch_failed", taskId: "task-1" })
  })
})

describe("sweepAutomations", () => {
  it("does not fire the same occurrence twice across overlapping sweeps", async () => {
    const store = await tempStore()
    const created = await store.create({
      name: "audit",
      repo: REPO,
      prompt: "p",
      schedule: "*/15 * * * *",
      missedRunGraceMinutes: 60,
    })
    const { deps, prompts } = fakeDeps({ store })
    await store.advanceNextRun(created.id, NOW - 60_000)

    await sweepAutomations(deps)
    await sweepAutomations(deps)

    expect(prompts).toHaveLength(1)
  })

  it("records skipped_missed without dispatching when past the grace window", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-automation-missed-"))
    const path = join(dir, "automations.json")
    writeFileSync(
      path,
      JSON.stringify({
        version: 1,
        automations: [
          {
            id: "missed",
            name: "audit",
            repo: REPO,
            prompt: "p",
            schedule: "0 9 * * *",
            enabled: true,
            nextRunAt: new Date(NOW - HOUR).toISOString(),
            missedRunGraceMinutes: 30,
            createdAt: new Date(NOW - 30 * 24 * HOUR).toISOString(),
            updatedAt: new Date(NOW - 30 * 24 * HOUR).toISOString(),
          },
        ],
        runs: [],
      }),
    )
    const store = new AutomationsStore(path, () => NOW)
    await store.init()
    const { deps, created: tasks } = fakeDeps({ store })

    await sweepAutomations(deps)

    expect(tasks).toEqual([])
    expect(store.runsFor("missed")[0]?.status).toBe("skipped_missed")
    expect(Date.parse(store.get("missed")?.nextRunAt ?? "")).toBeGreaterThan(NOW)
  })

  it("picks up a schedule armed by a previous daemon (restart survival)", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-automation-restart-"))
    const path = join(dir, "automations.json")

    const first = new AutomationsStore(path, () => NOW - HOUR)
    await first.init()
    const created = await first.create({
      name: "audit",
      repo: REPO,
      prompt: "p",
      schedule: "*/15 * * * *",
      missedRunGraceMinutes: 60,
    })

    const second = new AutomationsStore(path, () => NOW)
    await second.init()
    const { deps, prompts } = fakeDeps({ store: second })

    await sweepAutomations(deps)

    expect(prompts).toEqual([expect.stringMatching(/\n\np$/)])
    expect(second.get(created.id)).toBeDefined()
  })
})
