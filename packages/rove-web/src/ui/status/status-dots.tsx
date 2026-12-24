import { StatusDots as Dots } from "@sma1lboy/rove-ui/status-dots.tsx"
import type { RowStatus } from "rove-bridge/protocol"
import { type DotLook, statusMark } from "../../rail/rail-glyphs.ts"

export function StatusDots({ status }: { status: RowStatus | undefined }) {
  const { look } = statusMark(status)
  return <Dots key={look} look={look} since={status?.since ?? 0} />
}

export function LookDots({ look, animate = false }: { look: DotLook; animate?: boolean }) {
  return <Dots key={look} look={look} since={animate ? Date.now() : 0} />
}

export function BusyDots() {
  return <Dots look="working" since={Date.now()} />
}
