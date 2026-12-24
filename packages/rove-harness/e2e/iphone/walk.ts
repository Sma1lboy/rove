import type { Phone } from "./phone.ts"

export type Step = readonly [name: string, checks: number, run: () => Promise<void>]
export interface Walk {
  readonly phone: Phone
  readonly A: string
  readonly B: string
  readonly dir: string
  readonly check: (what: string, ok: boolean, detail?: unknown) => void
}
