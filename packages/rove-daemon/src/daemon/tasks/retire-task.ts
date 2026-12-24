import { deletionTargets } from "../../task-tree.ts"
import type { DaemonOrchestrator } from "../contracts/contracts.ts"
import { auditCheckpointsLeft, auditDeletionRequested } from "./task-deletion-audit.ts"
import type { TaskDeletionScheduler } from "./task-deletion-runner.ts"

export function taskRetirer(
  orch: Pick<DaemonOrchestrator, "getTask" | "listTasks" | "prepareTaskDeletion">,
  deletions: TaskDeletionScheduler,
): (taskId: string) => Promise<void> {
  return async (taskId) => {
    const targets = deletionTargets(orch.listTasks(), taskId)
    for (const id of targets) auditDeletionRequested(id, orch.getTask(id), undefined, { force: true })
    if (await orch.prepareTaskDeletion(taskId, { force: true }, auditCheckpointsLeft))
      for (const id of targets) deletions.enqueue(id)
  }
}
