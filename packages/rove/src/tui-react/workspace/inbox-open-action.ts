import type { AttentionInboxItem, RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { isRoutineInboxState } from "@sma1lboy/rove-daemon/daemon/protocol"
import { notifyInboxRpcFailure } from "./inbox-rpc-errors"

type InboxOpenRpc = Pick<RemoteOrchestrator, "dismissAttention" | "dismissRoutineAttention">

export function requestInboxItemOpen(
  item: AttentionInboxItem,
  available: boolean,
  rpc: InboxOpenRpc,
  notifyError: (message: string) => void,
): boolean {
  notifyInboxRpcFailure(dismissEpisode(item, rpc), "dismiss", notifyError)
  return available
}

export function dismissEpisode(item: AttentionInboxItem, rpc: InboxOpenRpc, explicit = false): Promise<boolean> {
  const automationId = item.detail?.routine?.automationId
  if (isRoutineInboxState(item.state) && automationId) return rpc.dismissRoutineAttention(automationId)
  if (item.state === "decision_needed") return Promise.resolve(false)
  if (item.state === "report_missing" && !explicit) return Promise.resolve(false)
  if (item.taskId === null) return Promise.resolve(false)
  const deliveryId = item.state === "report_missing" ? item.detail?.delivery?.id : undefined
  if (deliveryId === undefined) return rpc.dismissAttention(item.taskId, item.tabId, item.at)
  return rpc.dismissAttention(item.taskId, item.tabId, item.at, deliveryId)
}
