import type { BridgeClient } from "../bridge.ts"
import { prefsStore, setPref } from "../settings/prefs.ts"
import { useSelector } from "../store.ts"

export const STATUS_MARKS = ["both", "engine", "dots"] as const
export type StatusMarkStyle = (typeof STATUS_MARKS)[number]

export function useStatusMarkStyle(): StatusMarkStyle {
  return useSelector(prefsStore, (state) => state.prefs.statusMark ?? "both")
}

export function setStatusMarkStyle(client: BridgeClient, next: StatusMarkStyle): void {
  void setPref(client, "statusMark", next)
}
