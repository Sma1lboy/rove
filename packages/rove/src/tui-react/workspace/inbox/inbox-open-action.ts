import type { AttentionInboxItem, RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { attentionInboxItemKey } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { notifyInboxRpcFailure } from "./inbox-rpc-errors"

type InboxOpenRpc = Pick<RemoteOrchestrator, "updateAttention">

export function requestInboxItemOpen(
  item: AttentionInboxItem,
  available: boolean,
  rpc: InboxOpenRpc,
  notifyError: (message: string) => void,
): boolean {
  if (available) notifyInboxRpcFailure(updateEpisode(item, rpc, "read"), "mark read", notifyError)
  return available
}

export function updateEpisode(
  item: AttentionInboxItem,
  rpc: InboxOpenRpc,
  action: Parameters<InboxOpenRpc["updateAttention"]>[1],
): Promise<boolean> {
  if (action === "read" && !item.unread) return Promise.resolve(false)
  const gateId = item.detail?.gate?.id
  if ((gateId || item.state === "decision_needed") && action !== "read") return Promise.resolve(false)
  return rpc.updateAttention({ key: attentionInboxItemKey(item), at: item.at, gateId }, action)
}
