import type { ReactNode } from "react"
import { AgentGlyph, type AgentState } from "./agent-status"
import { cn } from "./cn"
import { Mark } from "./glyph"

export const CHAT_ROW =
  "m-0 flex min-h-7 min-w-0 items-center gap-1.5 font-mono text-meta leading-body text-subtle-foreground"
export const CHAT_ROW_LEAD = "inline-flex w-4 flex-none items-center justify-center"
export const CHAT_ROW_CHEVRON =
  "inline-flex items-center justify-center transition-transform duration-120 ease-snap motion-reduce:transition-none"
export const CHAT_ROW_GLYPH = "text-primary"
export const CHAT_ROW_FOLD =
  "fold-ease motion-reduce:[&::details-content]:transition-none [&[open]>summary_[data-fold-chevron]]:rotate-90"
export const chatRowSummary = (fit: boolean): string =>
  `${CHAT_ROW} -ml-2 ${fit ? "w-fit max-w-full" : "-mr-2"} cursor-pointer list-none rounded-item px-2 transition-colors duration-120 select-none hover:bg-accent hover:text-foreground active:bg-selected focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-ring motion-reduce:transition-none [&::-webkit-details-marker]:hidden`
export const toolDot = (state: "running" | "ok" | "failed"): string =>
  `inline-block size-1.5 flex-none self-center rounded-full transition-colors duration-180 ease-out motion-reduce:transition-none ${state === "ok" ? "bg-border-strong" : state === "failed" ? "bg-destructive" : "bg-primary motion-safe:animate-mark-pulse"}`
export const CHAT_FOLD_BODY = "pl-5.5"

export type ChatRowLead = "fold" | "running" | "ok" | "failed"

type DataAttrs = {
  readonly [key: `data-${string}`]: string | number | boolean | undefined
}

export function ChatRowLeadMark({ lead, doing = "thinking" }: { lead: ChatRowLead; doing?: AgentState }) {
  return (
    <span className={CHAT_ROW_LEAD} data-row-lead={lead} aria-hidden="true">
      {lead === "fold" ? (
        <span className={CHAT_ROW_CHEVRON} data-fold-chevron="">
          <Mark is="fold" />
        </span>
      ) : lead === "running" ? (
        <AgentGlyph state={doing} className={CHAT_ROW_GLYPH} />
      ) : (
        <span className={toolDot(lead)} />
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
    <Tag className={cn(CHAT_ROW, className)} title={title} {...rest}>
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
    <details className={cn(CHAT_ROW_FOLD, className)} open={open} {...rest}>
      <summary className={chatRowSummary(fit)} title={summaryTitle} data-tp-part={summaryPart}>
        <ChatRowLeadMark lead={lead} doing={doing} />
        {summary}
      </summary>
      <div className={CHAT_FOLD_BODY}>{children}</div>
    </details>
  )
}
