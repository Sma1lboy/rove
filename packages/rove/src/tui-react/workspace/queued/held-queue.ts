import type { DaemonRpcClient } from "@sma1lboy/rove-daemon/client/rpc.ts"
import type { QueueRow } from "@sma1lboy/rove-daemon/daemon/stores/prompt-queue.ts"
import type { TabStatus } from "@sma1lboy/rove-daemon/daemon/tasks/row-status.ts"
import { useCallback, useEffect, useRef, useState } from "react"

export type HeldItem = Omit<QueueRow, "waits"> & { readonly waits?: QueueRow["waits"] }

export interface QueueReply {
  readonly edited?: boolean
  readonly cancelled?: boolean
  readonly sending?: boolean
  readonly reason?: string
}

export interface HeldQueue {
  list(taskId: string): Promise<{ readonly items?: readonly HeldItem[] }>
  edit(id: string, text: string): Promise<QueueReply>
  cancel(id: string): Promise<QueueReply>
  send(id: string): Promise<QueueReply>
}

export const daemonQueue = (rpc: DaemonRpcClient): HeldQueue => ({
  list: (taskId) => rpc.request("queue.list", { taskId }),
  edit: (id, text) => rpc.request("queue.edit", { id, text }),
  cancel: (id) => rpc.request("queue.cancel", { id }),
  send: (id) => rpc.request("queue.send", { id }),
})

const POLL_MS = 4_000
const MISSES = 2
const RESTING: ReadonlySet<string | undefined> = new Set([undefined, "idle", "unseen"])

interface Held {
  readonly items: readonly HeldItem[]
  readonly misses: number
}

export function useHeldQueue(
  queue: HeldQueue,
  taskId: string,
  tabId: string,
  status: Pick<TabStatus, "kind" | "queue"> | undefined,
  pollMs = POLL_MS,
) {
  const [{ items, misses }, setHeld] = useState<Held>({ items: [], misses: 0 })
  const asked = useRef(0)
  const refresh = useCallback(async () => {
    const mine = ++asked.current
    const read = await queue.list(taskId).then(
      (reply) => (reply.items ?? []).filter((item) => item.tabId === tabId),
      () => null,
    )
    if (mine === asked.current)
      setHeld((now) => (read ? { items: read, misses: 0 } : { items: now.items, misses: now.misses + 1 }))
  }, [queue, taskId, tabId])
  const { kind, queue: stamp } = status ?? {}
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new status is the sign that what waits may have changed
  useEffect(() => {
    if (stamp !== "") void refresh()
    else {
      asked.current++
      setHeld((now) => (now.items.length + now.misses > 0 ? { items: [], misses: 0 } : now))
    }
  }, [refresh, kind, stamp])
  const watch = misses > 0 || (stamp === undefined && (items.length > 0 || !RESTING.has(kind)))
  useEffect(() => {
    if (!watch) return
    let reading = false
    const timer = setInterval(() => {
      if (reading) return
      reading = true
      void refresh().finally(() => {
        reading = false
      })
    }, pollMs)
    return () => clearInterval(timer)
  }, [watch, refresh, pollMs])
  return { items, unread: misses >= MISSES, refresh }
}
