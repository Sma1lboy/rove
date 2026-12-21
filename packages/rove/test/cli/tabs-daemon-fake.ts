import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { type TabsRpc, allocateTab } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import type { TabsState } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import type { SharedTabs, TabOp } from "@sma1lboy/rove-daemon/daemon/stores/tabs-ops.ts"
import { TabsStore } from "@sma1lboy/rove-daemon/daemon/stores/tabs-store.ts"

export async function mintEngineTab(
  client: TabsRpc,
  taskId: string,
  vendor?: VendorId,
  command?: string,
): Promise<string> {
  const tab = await allocateTab(client, taskId, {
    kind: "engine",
    title: null,
    ...(vendor ? { vendor } : {}),
    ...(command ? { engineCommand: command } : {}),
  })
  return tab.id
}

export interface TabsDaemon {
  readonly client: DaemonRpc
  readonly store: TabsStore
  readonly applied: Array<{ taskId: string; ops: readonly TabOp[] }>
  readonly requests: string[]
  tabs(taskId: string): TabsState | undefined
}

export function tabsDaemon(
  opts: {
    readonly seed?: Readonly<Record<string, unknown>>
    readonly extra?: Readonly<Record<string, (payload: Record<string, unknown>) => unknown>>
  } = {},
): TabsDaemon {
  const store = new TabsStore(
    { load: () => ({ ...(opts.seed ?? {}) }) as Record<string, SharedTabs>, save: () => {} },
    { publish: () => {} },
  )
  store.init()
  const applied: TabsDaemon["applied"] = []
  const requests: string[] = []
  const client: DaemonRpc = {
    subscribe: async () => ({}),
    onChannel: () => () => {},
    request: async <T>(name: string, raw?: unknown): Promise<T> => {
      requests.push(name)
      const payload = (raw ?? {}) as Record<string, unknown>
      const taskId = payload.taskId as string
      switch (name) {
        case "tabs.apply": {
          const ops = payload.ops as TabOp[]
          applied.push({ taskId, ops })
          return JSON.parse(JSON.stringify(store.apply(taskId, ops))) as T
        }
        case "tabs.get":
          return JSON.parse(JSON.stringify(store.get(taskId))) as T
        default: {
          const handler = opts.extra?.[name]
          if (!handler) throw new Error(`unexpected daemon request ${name}`)
          return (await handler(payload)) as T
        }
      }
    },
  } as DaemonRpc
  return {
    client,
    store,
    applied,
    requests,
    tabs: (taskId) => (store.get(taskId).state ?? undefined) as TabsState | undefined,
  }
}
