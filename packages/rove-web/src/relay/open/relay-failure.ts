import { t } from "../../i18n/index.ts"

export const GUEST_TOKEN_PREFIX = "guest-"
export const PARTICIPANT_TOKEN_PREFIX = "part-"
export const SPACE_TOKEN_PREFIX = "space-"

export function relayFailure(err: unknown, token: string | undefined): string {
  const message = err instanceof Error ? err.message : String(err)
  if (!/\b(4404|1011)\b|timed out|auth/i.test(message)) return t("relay.failed", { error: message })
  const guest =
    token?.startsWith(GUEST_TOKEN_PREFIX) ||
    token?.startsWith(PARTICIPANT_TOKEN_PREFIX) ||
    token?.startsWith(SPACE_TOKEN_PREFIX)
  return t(guest ? "guest.unreachable" : "relay.offline")
}
