import type { TaskActivityState } from "../contracts/contracts.ts"
import type { DaemonHandlerContext } from "../handlers/handlers.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import type { DaemonEventBus } from "../runtime/event-bus.ts"
import { pasteToDispatcher, workerLabel } from "./dispatcher-notify.ts"

export const HOLD_MS = 5_000
const NOTE_CHARS = 300
const STOPPED: ReadonlySet<TaskActivityState> = new Set(["permission_needed", "error"])

interface Stop {
  readonly state: TaskActivityState
  readonly note: string
  readonly since: number
  timer?: ReturnType<typeof setTimeout>
  told?: { readonly text: string; readonly at: number }
}

const oneLine = (note: string): string => {
  const line = note.replace(/\s+/g, " ").trim()
  return line.length > NOTE_CHARS ? `${line.slice(0, NOTE_CHARS)}…` : line
}

export class WorkerStops {
  private readonly stops = new Map<string, Stop>()
  private readonly off: () => void

  constructor(
    bus: Pick<DaemonEventBus, "onPublish">,
    private readonly ctx: () => DaemonHandlerContext,
    private readonly startedAt: number,
    private readonly holdMs = HOLD_MS,
  ) {
    this.off = bus.onPublish(({ channel, payload }) => {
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
      if (known) this.drop(key, known)
      return
    }
    const ctx = this.ctx()
    if (!ctx.orch.getTask(taskId)?.dispatcher) return
    const note = oneLine(ctx.activity.entryOf(taskId, tabId)?.detail?.note ?? "")
    if (known?.state === state) {
      const answered = (ctx.rowStatus?.answeredAt(taskId, tabId) ?? 0) > (known.told?.at ?? Number.POSITIVE_INFINITY)
      if (!answered && (note === known.note || !note)) return
    }
    if (known) this.drop(key, known)
    if (since < this.startedAt - this.holdMs) return
    const stop: Stop = { state, note, since }
    stop.timer = setTimeout(() => void this.tell(key, stop, taskId, tabId), this.holdMs)
    stop.timer.unref?.()
    this.stops.set(key, stop)
  }

  private drop(key: string, stop: Stop): void {
    clearTimeout(stop.timer)
    this.stops.delete(key)
    if (!stop.told) return
    const [taskId = ""] = key.split("::")
    const ctx = this.ctx()
    const to = ctx.orch.getTask(taskId)?.dispatcher
    if (to) ctx.promptQueue?.withdrawNotice(to.taskId, to.tabId, stop.told.text)
  }

  private async tell(key: string, stop: Stop, taskId: string, tabId: string): Promise<void> {
    if (this.stops.get(key) !== stop) return
    const ctx = this.ctx()
    if ((ctx.rowStatus?.answeredAt(taskId, tabId) ?? 0) >= stop.since) return
    const worker = ctx.orch.getTask(taskId)
    if (!worker || worker.deletion || worker.archived) return
    const api = ctx.runtime.roveApiInvocation()
    const reason = stop.note ? `: ${stop.note}` : ""
    const signIn = ctx.runtime.signInCommand?.(worker.vendor, stop.note)
    const what =
      stop.state === "permission_needed"
        ? `is waiting for an answer in ${tabId}${reason}. It takes no messages until the user answers in that terminal. See the question: \`${api} read-output --task-id ${taskId} --tab ${tabId} --source terminal\``
        : signIn
          ? `is signed out in ${tabId}${reason}. Ask the user to run \`${signIn}\`, then send it a message to continue`
          : `stopped on an error in ${tabId}${reason}. Send it a message to continue, or ask the user`
    const text = `[ROVE WORKER] ${workerLabel(worker)} ${what}.`
    stop.told = { text, at: Date.now() }
    await pasteToDispatcher(ctx, worker, text).catch((err) => logDaemonError("worker-stops", err))
  }
}
