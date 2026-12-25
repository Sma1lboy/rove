import type { ReactNode } from "react"
import { ContextWedge } from "../chat-composer"
import { cn } from "../cn"
import { CountPill } from "../count-badge"
import { Icon } from "../icon"
import { type DotLook, StatusDots } from "../status-dots"
import { AI_TINT } from "./copy-button"
import { TOOL_RUNNING } from "./tool-call"

const STATE_TONE: Readonly<Record<DotLook, string>> = {
  working: AI_TINT.info,
  waiting: AI_TINT.warning,
  paused: "text-muted-foreground",
  error: AI_TINT.danger,
  done: AI_TINT.success,
  idle: "text-muted-foreground",
}
const STATE_NAME: Readonly<Record<DotLook, string>> = {
  working: "Working",
  waiting: "Needs you",
  paused: "Paused",
  error: "Failed",
  done: "Done",
  idle: "Idle",
}

export const SESSION_CARD =
  "group/session relative flex min-w-0 flex-col gap-2 rounded-panel bg-panel p-4 font-sans transition-[background-color,scale] duration-120 ease-out has-[[data-open]:hover]:bg-[color-mix(in_oklab,var(--selected)_35%,var(--panel))] has-[[data-open]:active]:scale-99 has-[[data-open]:focus-visible]:outline-1 has-[[data-open]:focus-visible]:outline-offset-1 has-[[data-open]:focus-visible]:outline-ring motion-reduce:transition-none motion-reduce:has-[[data-open]:active]:scale-none"
const FACT = "flex min-w-0 items-center gap-1 text-meta text-subtle-foreground [&_svg]:flex-none"

export function SessionCard({
  title,
  state,
  stateLabel,
  branch,
  model,
  usage,
  added,
  removed,
  updated,
  preview,
  unread,
  selected = false,
  onOpen,
  actions,
  openLabel,
  className,
}: {
  title: string
  state: DotLook
  stateLabel?: string
  branch?: string
  model?: string
  usage?: { readonly percent: number }
  added?: number
  removed?: number
  updated?: string
  preview?: ReactNode
  unread?: number
  selected?: boolean
  onOpen?: () => void
  actions?: ReactNode
  openLabel?: string
  className?: string
}) {
  const changed = (added ?? 0) > 0 || (removed ?? 0) > 0
  return (
    <article
      className={cn(SESSION_CARD, selected && "outline-2 -outline-offset-2 outline-primary/60", className)}
      data-session={state}
      aria-current={selected || undefined}
    >
      {onOpen && (
        <button
          type="button"
          data-open=""
          aria-label={openLabel ?? title}
          className="absolute inset-0 cursor-pointer rounded-[inherit] border-none bg-transparent outline-none"
          onClick={onOpen}
        />
      )}
      <div className="flex min-h-5 min-w-0 items-center gap-2">
        <StatusDots look={state} />
        <span
          className={cn("min-w-0 truncate text-meta font-medium", STATE_TONE[state])}
          data-tip={stateLabel ?? STATE_NAME[state]}
          data-tip-cut=""
        >
          {stateLabel ?? STATE_NAME[state]}
        </span>
        <span className="ml-auto flex flex-none items-center gap-2">
          {updated && <span className="text-meta text-subtle-foreground tabular-nums">{updated}</span>}
          {unread ? <CountPill count={unread} /> : null}
        </span>
      </div>
      <h3
        className="m-0 line-clamp-2 text-title leading-[1.4] font-semibold text-foreground wrap-anywhere"
        title={title}
      >
        {title}
      </h3>
      {preview && (
        <p
          className={cn(
            "m-0 truncate font-mono text-meta",
            state === "working" ? TOOL_RUNNING : "text-muted-foreground",
          )}
          data-tip={typeof preview === "string" ? preview : undefined}
          data-tip-cut=""
        >
          {preview}
        </p>
      )}
      {(branch || model || usage || changed) && (
        <div className="flex min-w-0 items-center gap-3 pt-1">
          {branch && (
            <span className={cn(FACT, "shrink")} title={branch}>
              <Icon name="git-branch" size="xs" />
              <span className="min-w-0 truncate font-mono" data-tip={branch} data-tip-cut="">
                {branch}
              </span>
            </span>
          )}
          {model && (
            <span className={cn(FACT, "max-w-1/2 flex-none")}>
              <span className="min-w-0 truncate" data-tip={model} data-tip-cut="">
                {model}
              </span>
            </span>
          )}
          {usage && (
            <span className={cn(FACT, "flex-none tabular-nums [&_svg]:size-3.5")}>
              <ContextWedge percent={usage.percent} />
              {Math.round(usage.percent)}%
            </span>
          )}
          {changed && (
            <span className="ml-auto flex flex-none items-center gap-1 pl-1 font-mono text-meta tabular-nums">
              {(added ?? 0) > 0 && <span className={AI_TINT.success}>+{added}</span>}
              {(removed ?? 0) > 0 && <span className={AI_TINT.danger}>−{removed}</span>}
            </span>
          )}
        </div>
      )}
      {actions && <div className="relative z-1 flex min-w-0 flex-wrap justify-end gap-2 pt-2">{actions}</div>}
    </article>
  )
}

const BONE = "rounded-control bg-foreground/8 motion-safe:animate-mark-pulse"

export function SessionCardSkeleton({ label = "Loading session", className }: { label?: string; className?: string }) {
  return (
    <output
      aria-label={label}
      aria-busy="true"
      className={cn("flex min-w-0 flex-col gap-2 rounded-panel bg-panel p-4", className)}
    >
      <span className={cn(BONE, "h-3 w-20")} />
      <span className={cn(BONE, "mt-1 h-3.5 w-4/5")} />
      <span className={cn(BONE, "h-3 w-3/5")} />
      <span className="flex gap-3 pt-2">
        <span className={cn(BONE, "h-3 w-24")} />
        <span className={cn(BONE, "h-3 w-12")} />
      </span>
    </output>
  )
}
