import type { AttentionInboxItem } from "../../contracts/contracts.ts"
import { itemTab } from "../../contracts/contracts.ts"
import type { AttentionInboxStore } from "../../stores/attention-inbox.ts"
import type { DaemonActivityRegistry } from "../activity-registry.ts"

export async function dropGonePaneAsks(
  sessions: readonly { readonly key: string; readonly alive: boolean }[],
  askedAt: number,
  deps: {
    readonly activity: Pick<DaemonActivityRegistry, "replaySnapshot" | "clearTab">
    readonly inbox: Pick<AttentionInboxStore, "snapshot" | "deleteEpisode">
    readonly ownerOf: (taskId: string, tabId: string) => string
  },
): Promise<void> {
  const live = new Set(
    sessions.flatMap(({ key, alive }) => {
      const [taskId, tabId, pane] = key.split("::")
      return alive && taskId && tabId && pane ? [`${deps.ownerOf(taskId, tabId)}::${tabId}::${pane}`] : []
    }),
  )
  const gone = (taskId: string, tab: string, at: number) => at < askedAt && !live.has(`${taskId}::${tab}`)
  for (const { taskId, tabId, state, at } of deps.activity.replaySnapshot())
    if (tabId?.includes("::") && state === "permission_needed" && gone(taskId, tabId, at))
      deps.activity.clearTab(taskId, tabId)
  const asks = (item: AttentionInboxItem) => item.state === "permission_needed" && item.detail?.pane !== undefined
  for (const item of deps.inbox.snapshot().filter(asks)) {
    const tab = itemTab(item)
    if (item.taskId && tab && gone(item.taskId, tab, item.at)) await deps.inbox.deleteEpisode(item.taskId, tab, item.at)
  }
}
