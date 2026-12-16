import type { ReactNode } from "react"
import { cn } from "./cn"

export function ErrorLine({ className, children }: { className?: string; children: ReactNode }) {
  return children ? (
    <p role="alert" className={cn("wrap-anywhere text-destructive", className)}>
      {children}
    </p>
  ) : null
}
