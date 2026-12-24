import { VERB_GROUP_IDS } from "@sma1lboy/rove-api/cli/api/verbs/types.ts"
import { findVerb } from "@sma1lboy/rove-api/cli/api/verbs/verbs.ts"
import { loadStateFile, updateStateFile } from "@sma1lboy/rove-core/state/store.ts"

export const INBOUND_KEY = "machineInbound"
export const INBOUND_CLASSES: readonly string[] = [...VERB_GROUP_IDS, "land", "credentials", "terminals"]
export const COMMAND_CLASSES: readonly string[] = ["create", "drive", "edit", "workitems", "routine", "land"]

const LAND_VERBS: ReadonlySet<string> = new Set(["land", "publish"])
const CREDENTIAL_VERBS: Readonly<Record<string, true>> = {
  "github-login": true,
  "github-logout": true,
  "github-sync": true,
  "github-apply": true,
}

export function inboundClassOf(verb: string): string | null {
  if (LAND_VERBS.has(verb)) return "land"
  if (Object.hasOwn(CREDENTIAL_VERBS, verb)) return "credentials"
  return findVerb(verb)?.group ?? null
}

export function deniedClasses(state: Record<string, unknown> = loadStateFile() as Record<string, unknown>): string[] {
  const raw = state[INBOUND_KEY]
  const deny = raw && typeof raw === "object" ? (raw as { deny?: unknown }).deny : undefined
  return Array.isArray(deny) ? deny.filter((c): c is string => typeof c === "string") : []
}

export function inboundRefusal(verb: string, state?: Record<string, unknown>): string | null {
  const cls = inboundClassOf(verb)
  return cls && deniedClasses(state).includes(cls) ? cls : null
}

export function setInbound(cls: string, allow: boolean): string[] {
  let next: string[] = []
  updateStateFile((state) => {
    const current = new Set(deniedClasses(state as Record<string, unknown>))
    if (allow) current.delete(cls)
    else current.add(cls)
    next = [...current].sort()
    ;(state as Record<string, unknown>)[INBOUND_KEY] = { deny: next }
    return true
  })
  return next
}
