import type { EngineActivityDetail } from "../contracts/contracts.ts"

export interface RecentEngineEvent {
  readonly kind: string
  readonly tabId?: string
  readonly vendor?: string
  readonly detail?: EngineActivityDetail
  readonly at: number
}

export const PER_TASK_CAP = 100
export const TASK_CAP = 100

export class EngineEventLog {
  private readonly byTask = new Map<string, RecentEngineEvent[]>()

  append(taskId: string, event: RecentEngineEvent): void {
    let list = this.byTask.get(taskId)
    if (list) {
      this.byTask.delete(taskId)
    } else if (this.byTask.size >= TASK_CAP) {
      const oldest = this.byTask.keys().next().value
      if (oldest !== undefined) this.byTask.delete(oldest)
    }
    if (!list) list = []
    this.byTask.set(taskId, list)
    list.push(event)
    if (list.length > PER_TASK_CAP) list.splice(0, list.length - PER_TASK_CAP)
  }

  recent(taskId: string, limit = PER_TASK_CAP): readonly RecentEngineEvent[] {
    const list = this.byTask.get(taskId) ?? []
    return limit >= list.length ? [...list] : list.slice(-limit)
  }

  clearTask(taskId: string): void {
    this.byTask.delete(taskId)
  }
}
