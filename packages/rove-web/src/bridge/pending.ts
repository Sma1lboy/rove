import type { Asks } from "../files/cut-short.ts"

export interface Pending {
  readonly op: string
  readonly asks: Asks
  readonly startedAt: number
  readonly resolve: (value: unknown) => void
  readonly reject: (err: Error) => void
  readonly progress?: (line: string) => void
  readonly bytes: number
  readonly pieces: string[]
  arrived: number
  big: boolean
  readonly again?: () => void
  readonly late?: number
}

export interface Unsent {
  readonly args: Record<string, unknown>
  readonly resolve: (value: unknown) => void
  readonly reject: (err: Error) => void
  posted: boolean
}
