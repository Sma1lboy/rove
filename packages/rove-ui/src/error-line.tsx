import type { ReactNode } from "react"
import { cn } from "./cn"

export function ErrorLine({ className, children }: { className?: string; children: ReactNode }) {
  return children ? (
    <p role="alert" className={cn("m-0 font-sans text-meta text-pretty wrap-anywhere text-destructive select-text", className)}>
      {children}
    </p>
  ) : null
}
