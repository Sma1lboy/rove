import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { buildDigest, buildOutcomes } from "@sma1lboy/rove-api/cli/api/handlers/task/handlers-digest.ts"
import type { AutomationRun, TaskOutcome } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import { describe, expect, it } from "vitest"
import { FakeClient, stubRuntime, taskFixture } from "./api-handler-fixtures.ts"

const runtime = stubRuntime()

function run(status: AutomationRun["status"]): AutomationRun {
  return {
    id: `r-${status}`,
    automationId: "a1",
    runNumber: 1,
    scheduledFor: "2026-08-07T09:00:00.000Z",
    status,
    trigger: "scheduled",
    at: "2026-08-07T09:00:01.000Z",
  }
}

describe("buildDigest", () => {
  it("buckets routine runs by status and never invents statuses it did not see", () => {
    const d = buildDigest("/repo/x", 0, [], [run("dispatched"), run("dispatched"), run("skipped_precheck")], [])
    expect(d.routines).toEqual({ runs: 3, byStatus: { dispatched: 2, skipped_precheck: 1 } })
  })
})

const outcome = (result: TaskOutcome["result"], input: number, usd: number | null, repo = "/repo/x"): TaskOutcome => ({
  taskId: `${result}-${input}`,
  title: "",
  repo,
  vendor: "claude",
  model: null,
  createdAt: "2026-12-01T00:00:00.000Z",
  endedAt: "2026-12-02T00:00:00.000Z",
  result,
  pr: null,
  additions: null,
  deletions: null,
  tokens: { input, cacheRead: 0, cacheWrite: 0, output: 0 },
  usd,
})

describe("buildOutcomes", () => {
  it("charges failed sessions to the merged ones and leaves out what it cannot measure", () => {
    const rows = [
      outcome("merged", 100, 1),
      outcome("merged", 300, 3),
      outcome("merged", 0, null),
      outcome("closed", 200, 2),
      outcome("abandoned", 400, null),
    ]
    expect(buildOutcomes(rows)).toEqual({
      merged: 3,
      closed: 1,
      abandoned: 1,
      avgMerged: { tau: 200, usd: 2 },
      costPerMerged: { tau: 500, usd: 3 },
      unmeasured: 1,
      unpriced: 2,
    })
    expect(buildOutcomes([outcome("closed", 1, 1)]).costPerMerged).toEqual({ tau: null, usd: null })
  })
})

describe("digest handler", () => {
  const inWindow = new Date(Date.now() - 3600_000).toISOString()
  const outOfWindow = new Date(Date.now() - 30 * 86_400_000).toISOString()

  it("drops tasks outside the window, other repos, and non-card seats", async () => {
    const client = new FakeClient({
      "task.list": () => ({
        tasks: [
          taskFixture({ id: "fresh", repo: "/repo/x", updatedAt: inWindow }),
          taskFixture({ id: "stale", repo: "/repo/x", updatedAt: outOfWindow }),
          taskFixture({ id: "other", repo: "/repo/y", updatedAt: inWindow }),
          taskFixture({ id: "dir", kind: "dir", repo: "/repo/x", updatedAt: inWindow }),
        ],
      }),
      "taskOutcome.list": () => ({ outcomes: [outcome("merged", 1, 1), outcome("merged", 2, 1, "/repo/y")] }),
      "automation.list": () => ({ automations: [] }),
    })
    const result = (await invokeVerb("digest", ["--repo", "/repo/x"], { client, runtime })) as {
      tasks: { total: number }
      outcomes: { merged: number }
    }
    expect(result.tasks.total).toBe(1)
    expect(result.outcomes.merged).toBe(1)
    const all = (await invokeVerb("digest", [], { client, runtime })) as typeof result & { repo: null }
    expect(all).toMatchObject({ repo: null, tasks: { total: 2 }, outcomes: { merged: 2 } })
  })

  it("pulls runs only from this repo's routines and only inside the window", async () => {
    const client = new FakeClient({
      "task.list": () => ({ tasks: [] }),
      "taskOutcome.list": () => ({ outcomes: [outcome("merged", 1, 1), outcome("merged", 2, 1, "/repo/y")] }),
      "automation.list": () => ({
        automations: [
          { id: "mine", repo: "/repo/x" },
          { id: "theirs", repo: "/repo/y" },
        ],
      }),
      "automation.runs": (payload) => {
        const id = (payload as { id: string }).id
        if (id === "theirs") return { runs: [{ ...run("dispatched"), at: inWindow }] }
        return {
          runs: [
            { ...run("dispatched"), at: inWindow },
            { ...run("dispatch_failed"), at: outOfWindow },
          ],
        }
      },
    })
    const result = (await invokeVerb("digest", ["--repo", "/repo/x"], { client, runtime })) as {
      routines: { runs: number; byStatus: Record<string, number> }
    }
    expect(result.routines).toEqual({ runs: 1, byStatus: { dispatched: 1 } })
  })
})
