import type { DaemonOrchestrator, DaemonTask } from "../contracts/contracts.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import { teardownScope } from "../pty/pty-alias.ts"
import type { DaemonEventBus } from "../runtime/event-bus.ts"
import type { DaemonRuntimeAdapter } from "../runtime/runtime.ts"
import { auditDeletionFailed, auditDeletionRemoved } from "./task-deletion-audit.ts"

export interface TaskDeletionScheduler {
  enqueue(taskId: string): void
}

export class TaskDeletionRunner implements TaskDeletionScheduler {
  private readonly inFlight = new Map<string, Promise<void>>()

  constructor(
    private readonly orch: Pick<
      DaemonOrchestrator,
      "beginTaskDeletion" | "finishTaskDeletion" | "getTask" | "listTasks"
    >,
    private readonly runtime: Pick<DaemonRuntimeAdapter, "tearDownTaskSession">,
    private readonly clearTaskState: (taskId: string) => void | Promise<void>,
    private readonly bus?: Pick<DaemonEventBus, "publish">,
  ) {}

  enqueue(taskId: string): void {
    if (this.inFlight.has(taskId)) return
    const pending = Promise.resolve()
      .then(() => this.run(taskId))
      .catch((err) => logDaemonError("task-deletion", err))
      .finally(() => this.inFlight.delete(taskId))
    this.inFlight.set(taskId, pending)
  }

  resume(tasks: readonly DaemonTask[]): void {
    for (const task of tasks) {
      if (task.deletion?.phase === "queued" || task.deletion?.phase === "running") this.enqueue(task.id)
    }
  }

  async drain(): Promise<void> {
    await Promise.allSettled([...this.inFlight.values()])
  }

  private async run(taskId: string): Promise<void> {
    if (!(await this.orch.beginTaskDeletion(taskId))) return
    const task = this.orch.getTask(taskId)
    const scope = teardownScope(this.orch.listTasks(), taskId, new Set([taskId]))
    await this.clearTaskState(taskId)
    await this.runtime
      .tearDownTaskSession(taskId, scope)
      .catch((err) => logDaemonError("task-deletion-session-teardown", err))
    try {
      await this.orch.finishTaskDeletion(taskId)
    } catch (err) {
      auditDeletionFailed(taskId, task, err)
      this.announceFailure(taskId, task, err)
      throw err
    }
    auditDeletionRemoved(taskId, task)
  }

  private announceFailure(taskId: string, task: DaemonTask | undefined, err: unknown): void {
    const reason = err instanceof Error ? err.message : String(err)
    this.bus?.publish("notice.event", {
      title: `Delete failed: ${task?.title || taskId}`,
      body: `${reason} — the worktree and the task are still there.`,
      kind: "error",
      taskId,
      at: Date.now(),
      source: "task-deletion",
    })
  }
}
