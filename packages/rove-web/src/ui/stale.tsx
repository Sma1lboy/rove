import type { ReactNode } from "react"

export const staleClass = (stale: boolean): string =>
  `transition-[opacity,filter] duration-200 ease-out motion-reduce:transition-none ${stale ? "opacity-50 blur-[1.5px]" : ""}`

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
