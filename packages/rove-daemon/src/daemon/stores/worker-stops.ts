import type { TaskActivityState } from "../contracts/contracts.ts"
import type { DaemonHandlerContext } from "../handlers/handlers.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import type { DaemonEventBus } from "../runtime/event-bus.ts"
import { pasteToDispatcher, workerLabel } from "./dispatcher-notify.ts"

export const HOLD_MS = 5_000
const NOTE_CHARS = 300
const STOPPED: ReadonlySet<TaskActivityState> = new Set(["permission_needed", "error"])

interface Stop {
  readonly taskId: string
  readonly tabId: string
  readonly state: TaskActivityState
  readonly note: string
  readonly seenAt: number
  timer?: ReturnType<typeof setTimeout>
  told?: string
  leftAt?: number
}

const oneLine = (note: string): string => {
  const line = note.replace(/\s+/g, " ").trim()
  return line.length > NOTE_CHARS ? `${line.slice(0, NOTE_CHARS)}…` : line
}

export class WorkerStops {
  private readonly stops = new Map<string, Stop>()
  private readonly startedAt = Date.now()
  private readonly off: () => void

  constructor(
    bus: Pick<DaemonEventBus, "onPublish">,
    private readonly ctx: () => DaemonHandlerContext,
  ) {
    this.off = bus.onPublish(({ channel, payload }) => {
      if (channel === "row.status") {
        for (const stop of this.stops.values()) if (this.answered(stop)) this.retract(stop)
        return
      }
      if (channel !== "engine-state") return
      const p = payload as { taskId?: string; tabId?: string; state?: TaskActivityState; at?: number }
      if (p.taskId && p.tabId && p.state) this.see(p.taskId, p.tabId, p.state, p.at ?? Date.now())
    })
  }

  close(): void {
    this.off()
    for (const stop of this.stops.values()) clearTimeout(stop.timer)
    this.stops.clear()
  }

  private see(taskId: string, tabId: string, state: TaskActivityState, since: number): void {
    const key = `${taskId}::${tabId}`
    const known = this.stops.get(key)
    if (!STOPPED.has(state)) {
      if (!known || known.leftAt !== undefined) return
      if (this.retract(known) || !known.told) this.stops.delete(key)
      else known.leftAt = Date.now()
      return
    }
    const ctx = this.ctx()
    if (!ctx.orch.getTask(taskId)?.dispatcher || since < this.startedAt - HOLD_MS) return
    const entry = ctx.activity.entryOf(taskId, tabId)
    const note = oneLine(entry?.detail?.note ?? "")
    if (known?.state === state && !this.answered(known)) {
      const same = known.leftAt === undefined ? note === known.note || !note : this.stillAsking(entry, known.leftAt)
      if (same) {
        known.leftAt = undefined
        return
      }
    }
    if (known) this.retract(known)
    const stop: Stop = { taskId, tabId, state, note, seenAt: Date.now() }
    stop.timer = setTimeout(() => void this.tell(stop), HOLD_MS)
    stop.timer.unref?.()
    this.stops.set(key, stop)
  }

  private answered({ taskId, tabId, seenAt }: Stop): boolean {
    return (this.ctx().rowStatus?.answeredAt(taskId, tabId) ?? 0) >= seenAt
  }

  private stillAsking(entry: { readonly askingSince?: number } | undefined, leftAt: number): boolean {
    return entry?.askingSince !== undefined && entry.askingSince <= leftAt
  }

  private retract(stop: Stop): boolean {
    clearTimeout(stop.timer)
    if (!stop.told) return false
    const ctx = this.ctx()
    const to = ctx.orch.getTask(stop.taskId)?.dispatcher
    return !!to && ctx.promptQueue?.withdrawNotice(to.taskId, to.tabId, stop.told) === true
  }

  private async tell(stop: Stop): Promise<void> {
    if (this.answered(stop)) return
    const { taskId, tabId, state, note } = stop
    const ctx = this.ctx()
    const worker = ctx.orch.getTask(taskId)
    if (!worker || worker.deletion || worker.archived) return
    const api = ctx.runtime.roveApiInvocation()
    const reason = note ? `: ${note}` : ""
    const vendor = ctx.tabs?.get(taskId).state?.tabs.find((tab) => tab.id === tabId)?.vendor
    const [tab, pane] = tabId.split("::")
    const signIn = ctx.runtime.signInCommand?.(typeof vendor === "string" ? vendor : worker.vendor, note)
    const what =
      state === "permission_needed"
        ? pane
          ? `is waiting for an answer in a split pane of ${tab}${reason}. Ask the user to answer it there`
          : `is waiting for an answer in ${tabId}${reason}. It takes no messages until the user answers in that terminal. See the question: \`${api} read-output --task-id ${taskId} --tab ${tabId} --source terminal\`. If it is a question card and the user has decided: \`${api} question-answer --task-id ${taskId} --tab ${tabId}\``
        : signIn
          ? `is signed out in ${tabId}${reason}. Ask the user to run \`${signIn}\`, then send it a message to continue`
          : `stopped on an error in ${tabId}${reason}. Send it a message to continue, or ask the user`
    stop.told = `[ROVE WORKER] ${workerLabel(worker)} ${what}.`
    await pasteToDispatcher(ctx, worker, stop.told).catch((err) => logDaemonError("worker-stops", err))
  }
}
