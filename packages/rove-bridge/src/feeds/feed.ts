import { type TasksPayload, pushEvent } from "../transport/protocol.ts"
import { steadyOrder } from "./rows/steady-order.ts"
import { type PayloadIndex, type TasksPatch, archivedKeyOf, diffPayload, indexPayload } from "./tasks-patch.ts"

const serializedTasks = new WeakMap<TasksPayload, string>()
const serializedPatches = new WeakMap<TasksPatch, string>()

function encodeTasks(payload: TasksPayload): string {
  let frame = serializedTasks.get(payload)
  if (frame === undefined) {
    frame = pushEvent("tasks", payload)
    serializedTasks.set(payload, frame)
  }
  return frame
}

function encodePatch(patch: TasksPatch): string {
  let frame = serializedPatches.get(patch)
  if (frame === undefined) {
    frame = pushEvent("tasks.patch", patch)
    serializedPatches.set(patch, frame)
  }
  return frame
}

export function taskPusher(send: (frame: string) => void, patches: boolean) {
  return (payload: TasksPayload, patch: TasksPatch | null): void =>
    void send(patches && patch ? encodePatch(patch) : encodeTasks(payload))
}

const READ_SHARE = 0.2
const MAX_WAIT_MS = 250

export class TaskFeed {
  private latest: { payload: TasksPayload; readAt: number } | null = null
  private index: PayloadIndex | null = null
  private rev = 0
  private archivedKey = ""
  private readonly liveOrder = steadyOrder()
  private readonly archivedOrder = steadyOrder()
  private readonly listeners = new Set<(payload: TasksPayload, patch: TasksPatch | null) => void>()
  private timer: ReturnType<typeof setTimeout> | null = null
  private lastDone = Number.NEGATIVE_INFINITY
  private lastCost = 0
  private inflight: Promise<TasksPayload> | null = null
  private missed = false
  private queued: Promise<TasksPayload> | null = null

  constructor(
    private readonly read: () => Promise<TasksPayload>,
    private readonly now: () => number = Date.now,
  ) {}

  get active(): boolean {
    return this.listeners.size > 0
  }

  poke(): void {
    if (this.listeners.size === 0) this.missed = true
    if (this.listeners.size === 0 || this.timer) return
    const rest = Math.min(MAX_WAIT_MS, this.lastCost / READ_SHARE - this.lastCost)
    const wait = Math.max(0, this.lastDone + rest - this.now())
    this.timer = setTimeout(() => {
      this.timer = null
      this.refresh().catch(() => {})
    }, wait)
  }

  refresh(): Promise<TasksPayload> {
    if (this.inflight) {
      const again = (): Promise<TasksPayload> => {
        this.queued = null
        return this.refresh()
      }
      this.queued ??= this.inflight.then(again, again)
      return this.queued
    }
    this.missed = false
    const began = this.now()
    const p = this.read().then((read) => {
      this.lastDone = this.now()
      this.lastCost = this.lastDone - began
      const payload = {
        ...read,
        tasks: this.liveOrder(read.tasks),
        ...(read.archived ? { archived: this.archivedOrder(read.archived) } : {}),
      }
      const index = indexPayload(payload)
      const patch = this.index ? diffPayload(this.index, index, payload, this.rev) : null
      const changed = !this.index || patch !== null
      this.archivedKey = this.index ? (patch?.archivedKey ?? this.archivedKey) : archivedKeyOf(index)
      this.index = index
      if (changed) this.rev += 1
      const stamped = { ...payload, rev: this.rev, archivedKey: this.archivedKey }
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
    if (!this.latest || this.missed) return this.refresh()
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
