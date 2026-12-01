import { ulid } from "@sma1lboy/rove-core/orchestrator/index/ulid.ts"

export interface RoundSibling {
  readonly groupId?: string
  readonly title?: string
}

export function planRound(attempts: number, title?: string): readonly RoundSibling[] {
  const n = Math.max(1, Math.trunc(attempts))
  if (n === 1) return [title ? { title } : {}]
  const groupId = ulid()
  return Array.from({ length: n }, (_, i) => ({
    groupId,
    ...(title ? { title: `${title} #${i + 1}/${n}` } : {}),
  }))
}
