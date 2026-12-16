import { BridgeRequestError } from "../bridge.ts"
import { t } from "../i18n/index.ts"

export function requestErrorText(err: unknown): string {
  if (err instanceof BridgeRequestError && err.code === "NOT_CONNECTED") return t("workspace.connect.notConnected")
  return err instanceof Error ? err.message : String(err)
}
