import { workflowLimits } from "@sma1lboy/rove-core/state/prefs/workflow-limits.ts"
import { expect, it } from "vitest"

it("runs up to 16 agents at once by default, fewer on a small computer", () => {
  expect([64, 8, 2, 1].map((cpus) => workflowLimits({}, cpus))).toEqual([
    { parallel: 16, agents: 100 },
    { parallel: 6, agents: 100 },
    { parallel: 1, agents: 100 },
    { parallel: 1, agents: 100 },
  ])
})

it("uses the limits a person set, and ignores values that are not positive whole numbers", () => {
  expect(workflowLimits({ "workflow.maxParallel": 32, "workflow.maxAgents": "400" }, 8)).toEqual({
    parallel: 32,
    agents: 400,
  })
  expect(workflowLimits({ "workflow.maxParallel": 0, "workflow.maxAgents": "lots" }, 8)).toEqual({
    parallel: 6,
    agents: 100,
  })
})
