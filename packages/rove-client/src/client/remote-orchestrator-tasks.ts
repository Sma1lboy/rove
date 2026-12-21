import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { logClientError } from "@sma1lboy/rove-daemon/client/client-log.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { type TaskDelta, applyTaskDelta } from "@sma1lboy/rove-daemon/daemon/tasks/task-delta.ts"
import { deserializeTask } from "./remote-orchestrator-payloads.ts"

type Listed = { tasks?: SerializedTask[]; seq?: number }

export class TaskWire {
  rows: readonly SerializedTask[] = []
  private seq: number | null = null
  private resyncing = false
  private readonly decoded = new WeakMap<SerializedTask, Task>()

  constructor(
    private readonly setTasks: (next: Task[]) => void,
    private readonly fetchList: () => Promise<Listed>,
  ) {}

  reset(rows: readonly SerializedTask[], seq: number | undefined): void {
    this.seq = typeof seq === "number" ? seq : null
    this.publish(rows)
  }

  apply(delta: TaskDelta): boolean {
    if (this.resyncing || (this.seq !== null && delta.seq <= this.seq)) return false
    const next = this.seq !== null && delta.seq === this.seq + 1 ? applyTaskDelta(this.rows, delta) : null
    if (!next) {
      this.resync(delta.seq)
      return false
    }
    this.seq = delta.seq
    this.publish(next)
    return delta.remove.length > 0
  }

  private resync(got: number): void {
    logClientError("orch", `task.delta seq ${got} after ${this.seq ?? "none"} — re-reading the full task list`)
    this.resyncing = true
    this.fetchList()
      .then((res) => {
        if (Array.isArray(res.tasks)) this.reset(res.tasks, res.seq)
      })
      .catch(() => {})
      .finally(() => {
        this.resyncing = false
      })
  }

  private publish(rows: readonly SerializedTask[]): void {
    this.rows = rows
    this.setTasks(
      rows.map((row) => {
        let task = this.decoded.get(row)
        if (!task) {
          task = deserializeTask(row)
          this.decoded.set(row, task)
        }
        return task
      }),
    )
  }
}
