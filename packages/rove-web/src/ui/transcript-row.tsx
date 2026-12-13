import { AgentGlyph, type AgentState } from "@sma1lboy/rove-ui/agent-status.tsx"
import type { ReactNode } from "react"
import { cn } from "./cn.ts"
import { Mark } from "./glyph.tsx"
import * as s from "./transcript.ts"

export type ChatRowLead = "fold" | "running" | "ok" | "failed"

type DataAttrs = {
  readonly [key: `data-${string}`]: string | number | boolean | undefined
}

export function ChatRowLeadMark({ lead, doing = "thinking" }: { lead: ChatRowLead; doing?: AgentState }) {
  return (
    <span className={s.CHAT_ROW_LEAD} data-row-lead={lead} aria-hidden="true">
      {lead === "fold" ? (
        <span className={s.CHAT_ROW_CHEVRON} data-fold-chevron="">
          <Mark is="fold" />
        </span>
      ) : lead === "running" ? (
        <AgentGlyph state={doing} className={s.CHAT_ROW_GLYPH} />
      ) : (
        <span className={s.toolDot(lead)} />
      )}
    </span>
  )
}

export function ChatRow({
  as = "p",
  lead,
  doing,
  className,
  title,
  children,
  ...rest
}: {
  as?: "p" | "output" | "div"
  lead: ChatRowLead
  doing?: AgentState
  className?: string
  title?: string
  children: ReactNode
} & DataAttrs) {
  const Tag = as
  return (
    <Tag className={cn(s.CHAT_ROW, className)} title={title} {...rest}>
      <ChatRowLeadMark lead={lead} doing={doing} />
      {children}
    </Tag>
  )
}

export function ChatFoldRow({
  lead = "fold",
  fit = false,
  open,
  doing,
  className,
  summary,
  summaryTitle,
  summaryPart,
  children,
  ...rest
}: {
  lead?: ChatRowLead
  doing?: AgentState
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
        <ChatRowLeadMark lead={lead} doing={doing} />
        {summary}
      </summary>
      <div className={s.CHAT_FOLD_BODY}>{children}</div>
    </details>
  )
}
