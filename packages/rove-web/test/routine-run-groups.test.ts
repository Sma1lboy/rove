import { expect, test } from "bun:test"
import { groupRuns } from "../src/routines/routine-run-log.ts"

const run = (n: number, over: Record<string, unknown> = {}) =>
  ({
    id: `r${n}`,
    automationId: "a",
    runNumber: n,
    scheduledFor: "",
    status: "skipped_unavailable",
    trigger: "scheduled",
    at: "",
    error: "repo does not exist",
    ...over,
  }) as never

test("back-to-back runs with the same outcome fold into one row; a different one or a run with a session or other output stays alone", () => {
  const groups = groupRuns([
    run(9),
    run(8),
    run(7),
    run(6, { status: "dispatched", error: undefined, taskId: "t" }),
    run(5),
    run(4, { error: "other" }),
  ])
  expect(groups.map((g) => g.runs.map((r) => (r as { runNumber: number }).runNumber))).toEqual([
    [9, 8, 7],
    [6],
    [5],
    [4],
  ])
})
