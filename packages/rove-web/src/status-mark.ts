import type { BridgeClient } from "./bridge.ts"
import { setPref, usePrefs } from "./prefs.ts"

export const STATUS_MARKS = ["both", "engine", "dots"] as const
export type StatusMarkStyle = (typeof STATUS_MARKS)[number]

export function useStatusMarkStyle(): StatusMarkStyle {
  return usePrefs().prefs.statusMark ?? "both"
}

export function setStatusMarkStyle(client: BridgeClient, next: StatusMarkStyle): void {
  void setPref(client, "statusMark", next)
}
