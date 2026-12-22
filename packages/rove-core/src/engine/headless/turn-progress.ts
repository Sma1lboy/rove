export interface TurnPlan {
  readonly done: number
  readonly total: number
}

export type TurnPhase = "thinking" | "writing" | "preparing" | "tool"

export interface TurnProgress {
  readonly startedAt: number
  readonly movedAt: number
  readonly phase: TurnPhase
  readonly plan?: TurnPlan
}

export const planOf = (statuses: readonly unknown[]): TurnPlan | undefined =>
  statuses.length > 0
    ? { done: statuses.filter((status) => status === "completed").length, total: statuses.length }
    : undefined
