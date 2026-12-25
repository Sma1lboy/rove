import { type ReactNode, useId, useLayoutEffect, useRef, useState } from "react"
import { AgentGlyph } from "../agent-status"
import { Chevron } from "../chevron"
import { cn } from "../cn"
import { Icon } from "../icon"
import { Fold } from "../motion"
import { clock, useElapsed } from "./elapsed"
import { TOOL_ROW, TOOL_RUNNING } from "./tool-call"

export const REASONING_TEXT =
  "font-sans text-body leading-[1.6] text-muted-foreground wrap-anywhere whitespace-pre-wrap [&_p]:m-0"
const RAIL = "ml-[8.5px] border-0 border-l-hairline border-solid border-border-strong/35 pl-[17px]"

const STEP_DOT = {
  done: "bg-border-strong",
  active: "bg-primary motion-safe:animate-mark-pulse",
  todo: "bg-control outline-hairline outline-border-strong",
} as const

export function ReasoningStep({
  label,
  note,
  duration,
  state = "done",
  className,
  children,
}: {
  label: ReactNode
  note?: ReactNode
  duration?: string
  state?: keyof typeof STEP_DOT
  className?: string
  children?: ReactNode
}) {
  return (
    <div
      className={cn("relative flex min-w-0 flex-col gap-2 motion-safe:animate-rise-in", className)}
      data-step={state}
    >
      <span
        className={cn("absolute top-[0.55em] -left-[21.5px] block size-2 rounded-full", STEP_DOT[state])}
        aria-hidden="true"
      />
      <span className="flex min-w-0 items-baseline gap-3">
        <span
          className={cn(
            "min-w-0",
            state === "active" ? `w-fit font-medium ${TOOL_RUNNING}` : state === "todo" ? "text-subtle-foreground" : "",
          )}
        >
          {label}
        </span>
        {duration && (
          <span className="ml-auto flex-none text-meta text-subtle-foreground tabular-nums">{duration}</span>
        )}
      </span>
      {note && <span className="-mt-1 min-w-0 text-meta text-subtle-foreground">{note}</span>}
      {children && <div className="flex min-w-0 flex-wrap gap-1 text-meta">{children}</div>}
    </div>
  )
}

export function ReasoningChip({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex min-h-6 max-w-full items-center gap-1 rounded-control bg-control px-2 font-sans text-meta text-muted-foreground [&_svg]:size-3 [&_svg]:flex-none",
        className,
      )}
    >
      {children}
    </span>
  )
}

export function Reasoning({
  streaming = false,
  since,
  seconds,
  open: held,
  defaultOpen,
  onOpenChange,
  thinkingLabel = "Thinking",
  doneLabel = (took) => (took ? `Thought for ${took}` : "Thought it through"),
  action,
  className,
  children,
}: {
  streaming?: boolean
  since?: number
  seconds?: number
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  thinkingLabel?: string
  doneLabel?: (took: string | undefined) => string
  action?: ReactNode
  className?: string
  children: ReactNode
}) {
  const [own, setOwn] = useState<boolean | undefined>(defaultOpen)
  const open = held ?? own ?? false
  const peek = streaming && held === undefined && own === undefined
  const body = useId()
  const live = useElapsed(since, streaming)
  const frozen = useRef<number | undefined>(undefined)
  if (streaming && live !== undefined) frozen.current = live
  const ms = seconds !== undefined ? seconds * 1000 : streaming ? live : frozen.current
  const took = ms === undefined ? undefined : clock(ms).replace(/\.\d+s$/, "s")
  const peekBox = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = peekBox.current
    if (peek && el) el.scrollTop = el.scrollHeight
  })
  return (
    <div className={cn("flex max-w-full min-w-0 flex-col", className)} data-reasoning={streaming ? "live" : "done"}>
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          className={cn(TOOL_ROW, "w-fit")}
          aria-expanded={open}
          aria-controls={body}
          onClick={() => {
            setOwn(!open)
            onOpenChange?.(!open)
          }}
        >
          <span className="grid size-4.5 flex-none place-items-center" aria-hidden="true">
            {streaming ? <AgentGlyph state="thinking" className="text-primary" /> : <Icon name="sparkles" />}
          </span>
          <span
            className={cn("min-w-0 truncate", streaming && `font-medium ${TOOL_RUNNING}`)}
            data-tip={streaming ? thinkingLabel : doneLabel(took)}
            data-tip-cut=""
          >
            {streaming ? thinkingLabel : doneLabel(took)}
          </span>
          {streaming && took && (
            <span className="flex-none font-sans text-meta whitespace-nowrap text-subtle-foreground tabular-nums">
              {took}
            </span>
          )}
          <Chevron className={cn("text-subtle-foreground", open ? "" : "-rotate-90")} />
        </button>
        {streaming && action}
      </div>
      <Fold open={open || peek}>
        <div
          id={body}
          ref={peekBox}
          className={cn(
            RAIL,
            REASONING_TEXT,
            "mt-1 mb-2 flex flex-col gap-2",
            peek &&
              "max-h-[4.8em] overflow-hidden mask-[linear-gradient(to_bottom,transparent,black_1.6em)] [overflow-anchor:none]",
          )}
        >
          {children}
        </div>
      </Fold>
    </div>
  )
}
