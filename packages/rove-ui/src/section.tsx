import type { ReactNode } from "react"
import { cn } from "./cn"

export const SECTION = "flex flex-col gap-1 px-3.5 pt-4"
export const SECTION_HEAD =
  "m-0 mb-1 flex items-center gap-1.5 font-sans text-meta font-semibold text-subtle-foreground"

export function Section({
  title,
  trailing,
  hidden,
  children,
}: {
  readonly title: string
  readonly trailing?: ReactNode
  readonly hidden?: boolean
  readonly children: ReactNode
}) {
  return (
    <section className={cn(SECTION, hidden && "hidden")}>
      <h3 className={SECTION_HEAD}>
        {title}
        {trailing ? <> {trailing}</> : null}
      </h3>
      {children}
    </section>
  )
}
