import type { ReactNode } from "react"
import { cn } from "./cn.ts"

export function ErrorLine({ className, children }: { className?: string; children: ReactNode }) {
  return children ? (
    <p role="alert" className={cn("text-error", className)}>
      {children}
    </p>
  ) : null
}
