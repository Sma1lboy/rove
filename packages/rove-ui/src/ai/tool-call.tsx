import { type ReactNode, useId, useState } from "react"
import { AgentGlyph, type AgentState, agentStateFor } from "../agent-status"
import { Chevron } from "../chevron"
import { cn } from "../cn"
import { Mark } from "../glyph"
import { Fold } from "../motion"
import { CodeBlock } from "./code-block"
import { AI_FOCUS, AI_NESTED, AI_TINT } from "./copy-button"
import { clock, useElapsed } from "./elapsed"

export type ToolState = "waiting" | "running" | "ok" | "failed" | "denied"

export const TOOL_ROW = `group/tool -mx-2 flex min-h-8 min-w-0 cursor-pointer items-center gap-2 rounded-item border-none bg-transparent px-2 text-left font-sans text-body text-muted-foreground transition-colors duration-120 ease-out select-none hover:bg-accent hover:text-foreground aria-expanded:text-foreground disabled:cursor-default disabled:hover:bg-transparent motion-reduce:transition-none touch:min-h-11 ${AI_FOCUS} focus-visible:-outline-offset-1!`
export const TOOL_NAME = "flex-none font-medium text-foreground"
export const TOOL_RUNNING =
  "bg-[linear-gradient(90deg,var(--muted-foreground)_0%,var(--muted-foreground)_35%,var(--foreground)_50%,var(--muted-foreground)_65%,var(--muted-foreground)_100%)] bg-size-[300%_100%] bg-clip-text text-transparent motion-safe:animate-shimmer motion-reduce:text-foreground"
export const TOOL_BODY = `${AI_NESTED} flex flex-col gap-2 pt-1 pb-2 pl-6.5`
export const TOOL_PART = "font-sans text-meta font-medium text-subtle-foreground"
const LEAD = "grid size-4.5 flex-none place-items-center"

export function ToolMark({ state, doing = "executing" }: { state: ToolState; doing?: AgentState }) {
  return (
    <span className={LEAD} data-tool-state={state} aria-hidden="true">
      {state === "running" ? (
        <AgentGlyph state={doing} className="text-primary" />
      ) : state === "waiting" ? (
        <span className="size-1.5 rounded-full bg-warning motion-safe:animate-mark-pulse" />
      ) : (
        <span
          key={state}
          className={cn(
            "grid size-4 place-items-center rounded-full text-[10px] motion-safe:animate-pop",
            state === "failed"
              ? `bg-[color-mix(in_oklab,var(--destructive)_14%,var(--panel))] ${AI_TINT.danger}`
              : "bg-foreground/8 text-muted-foreground",
          )}
        >
          <Mark is={state === "ok" ? "check" : state === "denied" ? "minus" : "x"} />
        </span>
      )}
    </span>
  )
}

const asText = (value: unknown): string => (typeof value === "string" ? value : JSON.stringify(value, null, 2))

export function ToolPart({
  label,
  value,
  language,
  children,
}: {
  label: string
  value?: unknown
  language?: string
  children?: ReactNode
}) {
  return (
    <section className="flex min-w-0 flex-col gap-1">
      <h4 className={cn("m-0", TOOL_PART)}>{label}</h4>
      {children ??
        (value !== undefined && (
          <CodeBlock
            code={asText(value)}
            language={language ?? (typeof value === "string" ? "text" : "json")}
            header={false}
            maxLines={10}
          />
        ))}
    </section>
  )
}

export function ToolCall({
  name,
  summary,
  summaryTip,
  state,
  since,
  duration,
  doing,
  input,
  output,
  error,
  open: held,
  defaultOpen = false,
  onOpenChange,
  inputLabel = "Input",
  outputLabel = "Output",
  errorLabel = "Error",
  stateLabel,
  className,
  children,
}: {
  name: string
  summary?: ReactNode
  summaryTip?: string
  state: ToolState
  since?: number
  duration?: string
  doing?: AgentState
  input?: unknown
  output?: unknown
  error?: ReactNode
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  inputLabel?: string
  outputLabel?: string
  errorLabel?: string
  stateLabel?: string
  className?: string
  children?: ReactNode
}) {
  const [own, setOwn] = useState(defaultOpen)
  const open = held ?? own
  const body = useId()
  const live = useElapsed(since, state === "running")
  const took = duration ?? (state === "running" && live !== undefined ? clock(live) : undefined)
  const folds = input !== undefined || output !== undefined || !!error || !!children
  const says =
    stateLabel ??
    { waiting: "waiting for you", running: "running", ok: "done", failed: "failed", denied: "not allowed" }[state]
  const told = !took && (state === "waiting" || state === "denied")
  return (
    <div className={cn("flex min-w-0 flex-col", className)} data-tool={name} data-state={state}>
      <button
        type="button"
        className={TOOL_ROW}
        aria-expanded={folds ? open : undefined}
        aria-controls={folds ? body : undefined}
        disabled={!folds}
        onClick={() => {
          setOwn(!open)
          onOpenChange?.(!open)
        }}
      >
        <ToolMark state={state} doing={doing ?? agentStateFor(name)} />
        <span
          className={cn(
            "truncate font-medium",
            summary ? "max-w-[60%] flex-none" : "min-w-0",
            state === "running"
              ? TOOL_RUNNING
              : state === "failed"
                ? AI_TINT.danger
                : state === "denied"
                  ? "text-subtle-foreground line-through"
                  : "text-foreground",
          )}
          data-tip={name}
          data-tip-cut=""
        >
          {name}
        </span>
        {summary && (
          <span
            className="min-w-0 flex-1 truncate font-mono text-meta"
            data-tip={summaryTip ?? (typeof summary === "string" ? summary : undefined)}
            data-tip-cut=""
          >
            {summary}
          </span>
        )}
        {!told && <span className="sr-only">{says}</span>}
        <span className={cn("flex items-center gap-2", told ? "min-w-0" : "flex-none", !summary && "ml-auto")}>
          {took && (
            <span className="flex-none font-sans text-meta whitespace-nowrap text-subtle-foreground tabular-nums">
              {took}
            </span>
          )}
          {told && (
            <span
              className={cn(
                "block min-w-0 truncate font-sans text-meta first-letter:uppercase",
                state === "waiting" ? AI_TINT.warning : "text-subtle-foreground",
              )}
              data-tip={says}
              data-tip-cut=""
            >
              {says}
            </span>
          )}
          {folds ? (
            <Chevron
              className={cn(
                "text-subtle-foreground opacity-0 group-hover/tool:opacity-100 group-focus-visible/tool:opacity-100 group-aria-expanded/tool:opacity-100 touch:opacity-100",
                open ? "" : "-rotate-90",
              )}
            />
          ) : (
            <span className="w-2.5" aria-hidden="true" />
          )}
        </span>
      </button>
      {folds && (
        <Fold open={open}>
          <div id={body} className={TOOL_BODY}>
            {input !== undefined && <ToolPart label={inputLabel} value={input} />}
            {output !== undefined && <ToolPart label={outputLabel} value={output} />}
            {children}
            {error && (
              <ToolPart label={errorLabel}>
                <p
                  className={`m-0 rounded-item bg-[color-mix(in_oklab,var(--destructive)_10%,var(--panel))] px-3 py-2 font-mono text-meta leading-[1.6] wrap-anywhere whitespace-pre-wrap ${AI_TINT.danger}`}
                >
                  {error}
                </p>
              </ToolPart>
            )}
          </div>
        </Fold>
      )}
    </div>
  )
}

export function ToolGroup({
  label,
  labelTip,
  count,
  defaultOpen = false,
  children,
}: {
  label: ReactNode
  labelTip?: string
  count?: number
  defaultOpen?: boolean
  children: ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  const body = useId()
  return (
    <div className="flex min-w-0 flex-col">
      <button
        type="button"
        className={TOOL_ROW}
        aria-expanded={open}
        aria-controls={body}
        onClick={() => setOpen(!open)}
      >
        <span className={LEAD} aria-hidden="true">
          <Chevron className={cn("text-subtle-foreground", open ? "" : "-rotate-90")} />
        </span>
        <span
          className="min-w-0 truncate"
          data-tip={labelTip ?? (typeof label === "string" ? label : undefined)}
          data-tip-cut=""
        >
          {label}
        </span>
        {count !== undefined && (
          <span className="flex-none font-sans text-meta whitespace-nowrap text-subtle-foreground tabular-nums">
            {count}
          </span>
        )}
      </button>
      <Fold open={open} className="-mx-2">
        <div id={body} className="flex flex-col pr-2 pl-8.5">
          {children}
        </div>
      </Fold>
    </div>
  )
}
