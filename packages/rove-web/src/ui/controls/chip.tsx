import { Chip as Base, type ChipTone } from "@sma1lboy/rove-ui/chip.tsx"
import type { ReactNode } from "react"
import { TONE, type Tone } from "../status/tone.ts"

const GENERIC: Partial<Record<Tone, ChipTone>> = {
  accent: "primary",
  muted: "muted",
  attention: "danger",
  warning: "warning",
  info: "info",
  success: "success",
}

export function Chip({ tone, children }: { tone?: Tone; children: ReactNode }) {
  const generic = tone && GENERIC[tone]
  return (
    <Base plain tone={generic} className={tone && !generic ? TONE[tone] : undefined}>
      {children}
    </Base>
  )
}
