import type { ReactNode } from "react"
import { BOT_HEAD, BOT_SECTION } from "./bot.ts"
import { cn } from "./cn.ts"

export function BotSection({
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
    <section className={cn(BOT_SECTION, hidden && "hidden")}>
      <h3 className={BOT_HEAD}>
        {title}
        {trailing ? <> {trailing}</> : null}
      </h3>
      {children}
    </section>
  )
}
