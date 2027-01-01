export type EngineHooks = "installed" | "outdated" | "not-installed" | "unsupported"

export type AgentSetUp =
  | { readonly state: "in" | "out" | "waiting" | "none" }
  | { readonly state: "failed"; readonly file: string; readonly unreadable: boolean; readonly reason: string }

interface StatusLike {
  readonly account: { readonly kind: string } | null
  readonly accountError?: string
}

export type EngineHealthTone = "ready" | "attention" | "error" | "absent" | "unknown"

export type EngineLogin = "yes" | "no" | "unknown"

export interface EngineHealthFacts {
  readonly binaryFound: boolean | null | undefined
  readonly login: EngineLogin
  readonly hooks: EngineHooks
  readonly configIssue?: string
  readonly commandChosen: boolean
}

export interface EngineHealth {
  readonly key: string
  readonly tone: EngineHealthTone
}

export function engineHealth(facts: EngineHealthFacts): EngineHealth {
  if (facts.binaryFound === undefined) return { key: "settings.engines.status.checking", tone: "unknown" }
  if (facts.binaryFound === null) return { key: "settings.engines.status.unknown", tone: "unknown" }
  if (!facts.binaryFound)
    return facts.commandChosen
      ? { key: "settings.engines.status.notOnPath", tone: "attention" }
      : { key: "settings.engines.status.notInstalled", tone: "absent" }
  if (facts.configIssue) return { key: "settings.engines.status.integrationBlocked", tone: "error" }
  if (facts.login === "no") return { key: "settings.engines.status.signIn", tone: "attention" }
  if (facts.hooks === "outdated") return { key: "settings.engines.status.integrationOutdated", tone: "attention" }
  if (facts.hooks === "not-installed") return { key: "settings.engines.status.integrationMissing", tone: "attention" }
  return { key: "settings.engines.status.ready", tone: "ready" }
}

export function engineListed(
  binaryFound: boolean | null | undefined,
  commandChosen: boolean,
  isDefault: boolean,
): boolean {
  return binaryFound !== false || commandChosen || isDefault
}

export interface EngineOfferFacts {
  readonly installed: boolean | null | undefined
  readonly custom?: boolean
  readonly disabled?: boolean
}

export function engineOfferable(facts: EngineOfferFacts): boolean {
  if (facts.disabled) return false
  return facts.installed !== false || facts.custom === true
}

export function engineLogin(status: StatusLike | null | undefined): EngineLogin {
  if (!status || status.account === null || status.accountError) return "unknown"
  return status.account.kind === "none" ? "no" : "yes"
}
