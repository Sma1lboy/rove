import { Dots } from "@sma1lboy/rove-ui/dots.tsx"
import type { ReactNode } from "react"

export function WaitingMark({ waiting, children }: { waiting?: string; children: ReactNode }) {
  if (!waiting) return <>{children}</>
  return (
    <span className="inline-grid place-items-center">
      <span className="col-start-1 row-start-1 [animation:fade-out_120ms_ease-in_300ms_forwards]">{children}</span>
      <span className="col-start-1 row-start-1 [animation:fade-in_140ms_ease-out_300ms_backwards]" title={waiting}>
        <Dots />
      </span>
    </span>
  )
}
