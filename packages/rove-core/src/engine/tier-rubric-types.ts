import type { AutoRoutingTier } from "./auto-routing.ts"

export interface TierCriterion {
  readonly what: string
  readonly 边界: string
}

export interface TierExample {
  readonly task: string
  readonly tier: AutoRoutingTier
}

export interface TierRubric {
  readonly role: string
  readonly criterion: string
  readonly criteria: Readonly<Record<AutoRoutingTier, TierCriterion>>
  readonly examples: readonly TierExample[]
}
