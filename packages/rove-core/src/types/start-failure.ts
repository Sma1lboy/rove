export type EngineFailureKind = "badCommand" | "signIn" | "outdated" | "usageLimit"

export interface EngineStartFailure {
  readonly cause: EngineFailureKind | "notInstalled" | "stopped" | "unknown"
  readonly engine: string
  readonly vendor?: string
  readonly output?: string
  readonly fix?: string
}
