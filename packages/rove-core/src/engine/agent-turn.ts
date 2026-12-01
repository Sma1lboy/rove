import type { EngineUsageSnapshot } from "@sma1lboy/rove-core/types/engine.ts"

export interface AgentTurn {
  readonly id: string
  readonly sessionId: string
  readonly model?: string
  readonly startedAt: number
  readonly endedAt: number
  readonly usage?: EngineUsageSnapshot
}

export type EngineTurnReader = (transcriptPath: string) => Promise<readonly AgentTurn[]>
