import { availableParallelism } from "node:os"
import { loadStateFile } from "@sma1lboy/rove-core/state/store.ts"
import {
  WORKFLOW_AGENTS_DEFAULT,
  type WorkflowLimits,
} from "@sma1lboy/rove-daemon/daemon/contracts/workflow-contracts.ts"
import { normalizeMaxLiveEngines } from "./engine-limit.ts"

const PARALLEL_DEFAULT = 16

export function workflowLimits(
  state: Readonly<Record<string, unknown>> = loadStateFile(),
  cpus = availableParallelism(),
): WorkflowLimits {
  return {
    parallel:
      normalizeMaxLiveEngines(state["workflow.maxParallel"]) ?? Math.max(1, Math.min(PARALLEL_DEFAULT, cpus - 2)),
    agents: normalizeMaxLiveEngines(state["workflow.maxAgents"]) ?? WORKFLOW_AGENTS_DEFAULT,
  }
}
