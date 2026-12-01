import { type TasksPayload, pushEvent } from "./protocol.ts"
import { type PayloadIndex, type TasksPatch, diffPayload, indexPayload } from "./tasks-patch.ts"

export function taskPusher(send: (frame: string) => void, patches: boolean) {
  return (payload: TasksPayload, patch: TasksPatch | null): void =>
    void send(patches && patch ? pushEvent("tasks.patch", patch) : pushEvent("tasks", payload))
}

const READ_SHARE = 0.2
const MAX_WAIT_MS = 250

export class TaskFeed {
  private latest: { payload: TasksPayload; readAt: number } | null = null
  private index: PayloadIndex | null = null
  private rev = 0
  private readonly listeners = new Set<(payload: TasksPayload, patch: TasksPatch | null) => void>()
  private timer: ReturnType<typeof setTimeout> | null = null
  private lastDone = Number.NEGATIVE_INFINITY
  private lastCost = 0
  private inflight: Promise<TasksPayload> | null = null

  constructor(
    private readonly read: () => Promise<TasksPayload>,
    private readonly now: () => number = Date.now,
  ) {}

  get active(): boolean {
    return this.listeners.size > 0
  }

  poke(): void {
    if (this.listeners.size === 0 || this.timer) return
    const rest = Math.min(MAX_WAIT_MS, this.lastCost / READ_SHARE - this.lastCost)
    const wait = Math.max(0, this.lastDone + rest - this.now())
    this.timer = setTimeout(() => {
      this.timer = null
      this.refresh().catch(() => {})
    }, wait)
  }

  refresh(): Promise<TasksPayload> {
    if (this.inflight) return this.inflight
    const began = this.now()
    const p = this.read().then((payload) => {
      this.lastDone = this.now()
      this.lastCost = this.lastDone - began
      const index = indexPayload(payload)
      const patch = this.index ? diffPayload(this.index, index, payload, this.rev) : null
      const changed = !this.index || patch !== null
      this.index = index
      if (changed) this.rev += 1
      const stamped = { ...payload, rev: this.rev }
      this.latest = { payload: stamped, readAt: this.lastDone }
      if (changed) for (const listener of this.listeners) listener(stamped, patch)
      return stamped
    })
    this.inflight = p
    const clear = (): void => {
      if (this.inflight === p) this.inflight = null
    }
    p.then(clear, clear)
    return p
  }

  current(): Promise<TasksPayload> {
    if (!this.latest) return this.refresh()
    const elapsed = Math.max(0, this.now() - this.latest.readAt)
    const { payload } = this.latest
    return Promise.resolve({
      ...payload,
      tasks: payload.tasks.map((t) =>
        t.activity ? { ...t, activity: { ...t.activity, forMs: t.activity.forMs + elapsed } } : t,
      ),
    })
  }

  subscribe(listener: (payload: TasksPayload, patch: TasksPatch | null) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
}
