export const AUTO_FIX_MAX = 3

export interface AutoFixState {
  readonly attempts: number
  readonly lastSha?: string
  readonly stopped?: true
}

export interface AutoFixPr {
  readonly lifecycle: string
  readonly checkState: string
  readonly headSha?: string
}

export type AutoFixVerdict =
  | { readonly do: "skip" }
  | { readonly do: "wait" }
  | { readonly do: "fire" }
  | { readonly do: "stop" }
  | { readonly do: "reset" }

const AT_REST: Readonly<Record<string, true>> = { idle: true, turn_complete: true }

export function autoFixDecision(input: {
  readonly state: AutoFixState | undefined
  readonly pr: AutoFixPr | undefined
  readonly engine: string | undefined
}): AutoFixVerdict {
  const { state, pr, engine } = input
  if (!state || !pr) return { do: "skip" }
  if (pr.lifecycle !== "open" && pr.lifecycle !== "ready_to_merge") return { do: "skip" }
  if (pr.checkState === "passing") {
    return state.attempts > 0 || state.stopped || state.lastSha ? { do: "reset" } : { do: "skip" }
  }
  if (pr.checkState !== "failing" || !pr.headSha) return { do: "skip" }
  if (pr.headSha === state.lastSha) return { do: "skip" }
  if (state.stopped) return { do: "skip" }
  if (state.attempts >= AUTO_FIX_MAX) return { do: "stop" }
  return AT_REST[engine ?? ""] ? { do: "fire" } : { do: "wait" }
}

export function coerceAutoFix(value: unknown): AutoFixState | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined
  const v = value as { attempts?: unknown; lastSha?: unknown; stopped?: unknown }
  const attempts = typeof v.attempts === "number" && Number.isInteger(v.attempts) && v.attempts >= 0 ? v.attempts : 0
  return {
    attempts: Math.min(attempts, AUTO_FIX_MAX),
    ...(typeof v.lastSha === "string" && v.lastSha.length > 0 ? { lastSha: v.lastSha } : {}),
    ...(v.stopped === true ? { stopped: true as const } : {}),
  }
}
