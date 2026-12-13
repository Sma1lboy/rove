import type { ReactNode } from "react"
import { cn } from "./cn.ts"

export function ErrorLine({ className, children }: { className?: string; children: ReactNode }) {
  return children ? (
    <p role="alert" className={cn("text-destructive", className)}>
      {children}
    </p>
  ) : null
}
