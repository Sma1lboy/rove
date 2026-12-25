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

export function Reasoning({
  streaming = false,
  since,
  seconds,
  open: held,
  defaultOpen,
  onOpenChange,
  thinkingLabel = "Thinking",
  doneLabel = (took) => (took ? `Thought for ${took}` : "Thought it through"),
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
    <div className={cn("flex min-w-0 flex-col", className)} data-reasoning={streaming ? "live" : "done"}>
      <button
        type="button"
        className={cn(TOOL_ROW, "w-fit max-w-full")}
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
      <Fold open={open || peek}>
        <div
          id={body}
          ref={peekBox}
          className={cn(
            RAIL,
            REASONING_TEXT,
            "mt-1 mb-1.5 flex flex-col gap-2",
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
