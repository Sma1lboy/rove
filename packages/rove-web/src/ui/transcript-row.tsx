import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import type { ReactNode } from "react"
import { cn } from "./cn.ts"
import * as s from "./transcript.ts"

export type { ChatRowLead } from "@sma1lboy/rove-ui/chat-row.tsx"
import type { ChatRowLead } from "@sma1lboy/rove-ui/chat-row.tsx"

type DataAttrs = {
  readonly [key: `data-${string}`]: string | number | boolean | undefined
}

const DOT_DELAYS = [0, 160, 320] as const

export function ChatRowLeadMark({ lead }: { lead: ChatRowLead }) {
  return (
    <span className={s.CHAT_ROW_LEAD} data-row-lead={lead} aria-hidden="true">
      {lead === "fold" ? (
        <span className={s.CHAT_ROW_CHEVRON} data-fold-chevron="">
          <Mark is="fold" />
        </span>
      ) : lead === "running" ? (
        <span className={s.CHAT_ROW_DOTS}>
          {DOT_DELAYS.map((delay) => (
            <i key={delay} className={s.CHAT_ROW_DOT_PULSE} style={{ animationDelay: `${delay}ms` }} />
          ))}
        </span>
      ) : (
        <span className={s.toolDot(lead)} />
      )}
    </span>
  )
}

export function ChatRow({
  as = "p",
  lead,
  className,
  title,
  children,
  ...rest
}: {
  as?: "p" | "output" | "div"
  lead: ChatRowLead
  className?: string
  title?: string
  children: ReactNode
} & DataAttrs) {
  const Tag = as
  return (
    <Tag className={cn(s.CHAT_ROW, className)} title={title} {...rest}>
      <ChatRowLeadMark lead={lead} />
      {children}
    </Tag>
  )
}

export function ChatFoldRow({
  lead = "fold",
  fit = false,
  open,
  className,
  summary,
  summaryTitle,
  summaryPart,
  children,
  ...rest
}: {
  lead?: ChatRowLead
  fit?: boolean
  open?: boolean
  className?: string
  summary: ReactNode
  summaryTitle?: string
  summaryPart?: string
  children: ReactNode
} & DataAttrs) {
  return (
    <details className={cn(s.CHAT_ROW_FOLD, className)} open={open} {...rest}>
      <summary className={s.chatRowSummary(fit)} title={summaryTitle} data-tp-part={summaryPart}>
        <ChatRowLeadMark lead={lead} />
        {summary}
      </summary>
      <div className={s.CHAT_FOLD_BODY}>{children}</div>
    </details>
  )
}
