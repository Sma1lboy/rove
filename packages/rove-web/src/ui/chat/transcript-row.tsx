import {
  CHAT_FOLD_BODY,
  CHAT_ROW,
  CHAT_ROW_CHEVRON,
  CHAT_ROW_FOLD,
  CHAT_ROW_LEAD,
  type ChatRowLead,
  chatRowSummary,
  toolDot,
} from "@sma1lboy/rove-ui/chat-row.tsx"
import { cn } from "@sma1lboy/rove-ui/cn.ts"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import type { ReactNode } from "react"
import * as s from "./transcript.ts"

type DataAttrs = {
  readonly [key: `data-${string}`]: string | number | boolean | undefined
}

const DOT_DELAYS = [0, 160, 320] as const

const WHOLE_NAME = 22
const NAME_END = 16
export const columns = (text: string): number => text.length + text.replace(/[\x20-\x7e]/g, "").length

export function RowText({
  text,
  file = false,
  className,
  ...rest
}: { text: string; file?: boolean; className?: string } & DataAttrs) {
  const split = file && text.length > WHOLE_NAME
  const name = split ? text.slice(text.lastIndexOf("/") + 1) : text
  const end = split && name.length > WHOLE_NAME ? name.slice(-NAME_END) : name
  const folder = text.slice(0, text.length - name.length)
  const start = name.slice(0, name.length - end.length)
  const room = (after: string) => ({ maxWidth: `calc(100% - ${columns(after)}ch)` })
  return (
    <span className={className} {...rest}>
      {folder && (
        <span className={s.CHAT_FILE_FOLDER} style={room(name)}>
          <bdi dir="ltr">{folder}</bdi>
        </span>
      )}
      {start && (
        <span className={s.CHAT_FILE_START} style={room(end)}>
          {start}
        </span>
      )}
      {file ? (
        <span className={`${s.CHAT_FILE_FOLDER} max-w-full overflow-clip`}>
          <bdi dir="ltr">{end}</bdi>
        </span>
      ) : (
        end
      )}
    </span>
  )
}

export function ChatRowLeadMark({ lead }: { lead: ChatRowLead }) {
  return (
    <span className={CHAT_ROW_LEAD} data-row-lead={lead} aria-hidden="true">
      {lead === "fold" ? (
        <span className={CHAT_ROW_CHEVRON} data-fold-chevron="">
          <Mark is="fold" />
        </span>
      ) : lead === "running" ? (
        <span className={s.CHAT_ROW_DOTS}>
          {DOT_DELAYS.map((delay) => (
            <i key={delay} className={s.CHAT_ROW_DOT_PULSE} style={{ animationDelay: `${delay}ms` }} />
          ))}
        </span>
      ) : (
        <span className={toolDot(lead)} />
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
    <Tag className={cn(CHAT_ROW, className)} title={title} {...rest}>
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
    <details className={cn(CHAT_ROW_FOLD, className)} open={open} {...rest}>
      <summary className={chatRowSummary(fit)} title={summaryTitle} data-tp-part={summaryPart}>
        <ChatRowLeadMark lead={lead} />
        {summary}
      </summary>
      <div className={CHAT_FOLD_BODY}>{children}</div>
    </details>
  )
}
