import type { TaskRow, TasksPayload } from "rove-bridge/protocol"
import type { BridgeClient } from "../../bridge.ts"
import { requestRows } from "../../relay/rows.ts"
import { scheduleIdle } from "./boot-cache.ts"

const CACHE = "rove.archived.v1"
const KEEP_AFTER_MS = 2000
const MAX_TRIES = 5
const RETRY_MS = [2000, 5000, 15_000, 60_000]

interface ArchivedReply {
  readonly archivedKey: string
  readonly archived: readonly TaskRow[]
}

interface Served {
  get(): TasksPayload | null
  hold(payload: TasksPayload): void
  accept(payload: TasksPayload): void
}

const store = async (): Promise<Cache | null> => (typeof caches === "undefined" ? null : caches.open(CACHE))
const pathOf = (key: string): string => `/.archived/${encodeURIComponent(key)}`

async function kept(key: string): Promise<readonly TaskRow[] | null> {
  try {
    const rows: unknown = await (await (await store())?.match(pathOf(key)))?.json()
    return Array.isArray(rows) ? rows : null
  } catch {
    return null
  }
}

async function keepRows({ archivedKey, archived }: ArchivedReply): Promise<void> {
  try {
    const cache = await store()
    if (!cache || (await cache.match(pathOf(archivedKey)))) return
    for (const old of await cache.keys()) await cache.delete(old)
    await cache.put(pathOf(archivedKey), new Response(JSON.stringify(archived)))
  } catch {}
}

export function clearArchived(): void {
  if (typeof caches !== "undefined") void caches.delete(CACHE).catch(() => {})
}

export class ArchivedSync {
  private filling: Promise<void> | null = null
  private failures = 0
  private again: number | null = null
  private keptKey = ""
  private cancelKeep = () => {}

  constructor(
    private readonly client: BridgeClient,
    private readonly persist: boolean,
    private readonly served: Served,
  ) {}

  snapshot(payload: TasksPayload, open: string | null, shown: TasksPayload | null): void {
    const key = payload.archivedKey
    const before = this.served.get()
    if (payload.archived || !key) {
      this.served.accept(payload)
      return
    }
    if (before?.archived && before.archivedKey === key) {
      this.served.accept({ ...payload, archived: before.archived })
      return
    }
    const hold = open !== null && !shown?.archived && !payload.tasks.some((task) => task.id === open)
    if (hold) this.served.hold(payload)
    else this.served.accept(payload)
    this.failures = 0
    const filling = this.start()
    if (hold)
      void filling.then(() => {
        const now = this.served.get()
        if (now && !now.archived) this.served.accept(now)
      })
  }

  keep({ archivedKey, archived }: TasksPayload): void {
    if (!this.persist || !archivedKey || !archived || archivedKey === this.keptKey) return
    this.keptKey = archivedKey
    this.cancelKeep()
    this.cancelKeep = scheduleIdle(() => void keepRows({ archivedKey, archived }), KEEP_AFTER_MS)
  }

  private start(): Promise<void> {
    if (this.again !== null) window.clearTimeout(this.again)
    this.again = null
    this.filling ??= this.fill().finally(() => {
      this.filling = null
      const now = this.served.get()
      if (!now?.archivedKey || now.archived) return
      const wait = RETRY_MS[Math.min(this.failures++, RETRY_MS.length - 1)]
      this.again = window.setTimeout(() => {
        this.again = null
        void this.start()
      }, wait)
    })
    return this.filling
  }

  private async fill(): Promise<void> {
    for (let tries = 0; tries < MAX_TRIES; tries++) {
      const wanted = this.served.get()
      if (!wanted?.archivedKey || wanted.archived) return
      const reply = await this.read(wanted.archivedKey).catch(() => null)
      if (!reply) return
      const now = this.served.get()
      if (now?.archivedKey === reply.archivedKey) return this.served.accept({ ...now, archived: reply.archived })
    }
  }

  private async read(archivedKey: string): Promise<ArchivedReply> {
    const archived = this.persist ? await kept(archivedKey) : null
    return archived ? { archivedKey, archived } : requestRows<ArchivedReply>(this.client, "tasks.archived")
  }
}
