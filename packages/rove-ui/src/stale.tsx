import type { ReactNode } from "react"
import { Button } from "./button"
import { ErrorLine } from "./error-line"

export const PENDING_BLOCK = "rounded-item bg-accent motion-safe:animate-mark-pulse"

export const staleClass = (stale: boolean): string =>
  `motion-safe:animate-blur-in transition-[opacity,filter] duration-180 ease-out motion-reduce:transition-none ${stale ? "stale-on select-none opacity-50 blur-[1.5px] in-[.stale-on]:opacity-100 in-[.stale-on]:blur-none" : ""}`

export function Stale({
  stale,
  className = "",
  children,
}: { stale: boolean; className?: string; children: ReactNode }) {
  return (
    <div className={`${staleClass(stale)} ${className}`} aria-busy={stale || undefined}>
      {children}
    </div>
  )
}

const PENDING_WIDTHS = ["w-3/5", "w-2/5", "w-1/2"]

export function Pending({
  rows = 3,
  row = "h-7",
  className = "",
  label = "Loading",
}: { rows?: number; row?: string; className?: string; label?: string }) {
  const bars = Array.from({ length: rows }, (_, n) => n)
  return (
    <output className={`flex flex-col [animation:fade-in_140ms_ease-out_300ms_backwards] ${className}`} aria-busy aria-label={label} data-pending>
      {bars.map((bar) => (
        <span key={bar} className={`flex items-center ${row}`}>
          <span className={`h-3 ${PENDING_WIDTHS[bar % PENDING_WIDTHS.length]} ${PENDING_BLOCK}`} />
        </span>
      ))}
    </output>
  )
}

export function SectionPending(props: {
  failed: boolean
  error?: string
  rows?: number
  row?: string
  className?: string
  label?: string
  failedText?: (error: string) => string
  retryLabel?: string
  onRetry: () => void
}) {
  if (!props.failed)
    return <Pending rows={props.rows ?? 4} row={props.row} className={props.className} label={props.label} />
  const failedText = props.failedText ?? ((error: string) => `Could not load: ${error}`)
  return (
    <ErrorLine className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
      <span className="min-w-0">{failedText(props.error ?? "")}</span>
      <Button onClick={props.onRetry}>{props.retryLabel ?? "Retry"}</Button>
    </ErrorLine>
  )
}
