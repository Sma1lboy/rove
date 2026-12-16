import { botHidden } from "../bots/bots.ts"
import type { Entry } from "./transcript-data.ts"

const NO_MODEL =
  /issue with the selected model|model\b.*\b(is not available|is not supported|does not exist|not found)|model_not_found|invalid model/i
const NAMED = /selected model \(([^)]+)\)|model [`"']([^`"']+)[`"']|[`"']([^`"']+)[`"'] model/i

export function modelFailure(error: string): { readonly model: string } | null {
  if (!NO_MODEL.test(error)) return null
  const named = NAMED.exec(error)
  return { model: named?.[1] ?? named?.[2] ?? named?.[3] ?? "" }
}

export interface FailedTurnFacts {
  readonly kind: "model" | "other"
  readonly sent: string
  readonly ran: number
}

export function failedTurn(error: string, entries: readonly Entry[]): FailedTurnFacts {
  const at = entries.map((entry) => entry.role).lastIndexOf("user")
  const asked = entries[at]
  const mine = asked && !botHidden(asked) && !asked.interrupted && (!asked.via || asked.via.owner)
  return {
    kind: modelFailure(error) ? "model" : "other",
    sent: mine ? asked.text.trim() : "",
    ran: at < 0 ? 0 : entries.slice(at + 1).reduce((n, entry) => n + entry.tools.length, 0),
  }
}
