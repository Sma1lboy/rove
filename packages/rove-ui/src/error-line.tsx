import type { ReactNode } from "react"
import { cn } from "./cn"

export function ErrorLine({
  as: Tag = "p",
  className,
  children,
}: { as?: "p" | "span"; className?: string; children: ReactNode }) {
  return children ? (
    <Tag
      role="alert"
      className={cn(
        "m-0 font-sans text-meta text-pretty wrap-anywhere text-[color-mix(in_oklab,var(--destructive)_85%,var(--foreground))] select-text",
        className,
      )}
    >
      {children}
    </Tag>
  ) : null
}
