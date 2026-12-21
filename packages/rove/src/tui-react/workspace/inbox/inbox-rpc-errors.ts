import { t } from "@sma1lboy/rove-core/i18n/index.ts"
import { userFacingErrorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"

export type InboxRpcAction = "mark read" | "dismiss"

const FAILURE_KEY: Record<InboxRpcAction, string> = {
  "mark read": "tasks.toast.inboxMarkReadFailed",
  dismiss: "tasks.toast.inboxDismissFailed",
}

export function notifyInboxRpcFailure(
  request: Promise<unknown>,
  action: InboxRpcAction,
  notifyError: (message: string) => void,
): void {
  void request.catch((err) => notifyError(t(FAILURE_KEY[action], { error: userFacingErrorMessage(err) })))
}
