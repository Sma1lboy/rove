import { type ReactNode, useEffect, useId, useRef } from "react"
import { Button } from "../button"
import { cn } from "../cn"
import { Mark } from "../glyph"
import { Icon } from "../icon"
import { Fold } from "../motion"
import { AI_BLOCK, AI_NESTED, AI_TINT } from "./copy-button"

export type ApprovalState = "asking" | "allowed" | "denied"

export const APPROVAL_CARD = "flex min-w-0 flex-col gap-3 rounded-panel bg-panel p-4 outline-hairline outline-border/60"
export const APPROVAL_DETAIL = `${AI_BLOCK} ${AI_NESTED} m-0 max-h-48 min-w-0 overflow-auto scrollbar-thin px-3 py-2 font-mono text-meta leading-[1.6] text-foreground wrap-anywhere whitespace-pre-wrap`
const DECIDED =
  "flex min-h-8 min-w-0 items-center gap-2 font-sans text-body text-muted-foreground motion-safe:animate-fade-in"

export function Approval({
  title,
  tool,
  detail,
  reason,
  risk = "low",
  state,
  onAllow,
  onAllowAlways,
  onDeny,
  allowLabel = "Allow",
  alwaysLabel = "Always allow",
  denyLabel = "Deny",
  allowedLabel = "Allowed",
  deniedLabel = "Denied",
  riskLabel = "This can change or delete things outside the project.",
  busy = false,
  autoFocus = false,
  className,
}: {
  title: ReactNode
  tool?: string
  detail?: ReactNode
  reason?: ReactNode
  risk?: "low" | "high"
  state: ApprovalState
  onAllow: () => void
  onAllowAlways?: () => void
  onDeny: () => void
  allowLabel?: string
  alwaysLabel?: string
  denyLabel?: string
  allowedLabel?: string
  deniedLabel?: string
  riskLabel?: string
  busy?: boolean
  autoFocus?: boolean
  className?: string
}) {
  const head = useId()
  const card = useRef<HTMLDivElement>(null)
  const asking = state === "asking"
  const high = risk === "high"
  useEffect(() => {
    if (autoFocus && asking) card.current?.querySelector<HTMLButtonElement>("[data-allow]")?.focus()
  }, [autoFocus, asking])
  return (
    <section aria-labelledby={head} className={cn("flex min-w-0 flex-col", className)} data-approval={state}>
      <Fold open={asking}>
        <div ref={card} className={APPROVAL_CARD}>
          <div className="flex min-w-0 items-center gap-3">
            <span
              className={cn(
                "grid size-8 flex-none place-items-center rounded-full",
                high
                  ? `bg-[color-mix(in_oklab,var(--warning)_14%,var(--panel))] ${AI_TINT.warning}`
                  : `bg-primary-soft ${AI_TINT.primary}`,
              )}
              aria-hidden="true"
            >
              <Icon name="shield-lock" size="md" />
            </span>
            <span className="flex min-w-0 flex-col gap-0.5">
              <span id={head} className="font-sans text-title font-semibold text-foreground wrap-anywhere">
                {title}
              </span>
              {reason && <span className="font-sans text-meta text-muted-foreground wrap-anywhere">{reason}</span>}
            </span>
          </div>
          {detail !== undefined &&
            (typeof detail === "string" ? <pre className={APPROVAL_DETAIL}>{detail}</pre> : detail)}
          {high && (
            <p className={`m-0 flex items-start gap-1.5 font-sans text-meta ${AI_TINT.warning}`}>
              <Icon name="alert-triangle" className="mt-px flex-none" />
              {riskLabel}
            </p>
          )}
          <div className="flex min-w-0 flex-wrap justify-end gap-2">
            <Button size="lg" disabled={busy} onClick={onDeny}>
              {denyLabel}
            </Button>
            {onAllowAlways && (
              <Button size="lg" disabled={busy} onClick={onAllowAlways}>
                {alwaysLabel}
              </Button>
            )}
            <Button size="lg" tone={high ? "danger" : "primary"} disabled={busy} data-allow="" onClick={onAllow}>
              {allowLabel}
            </Button>
          </div>
        </div>
      </Fold>
      <output>
        {!asking && (
          <span className={DECIDED}>
            <span
              className={cn(
                "grid size-4 flex-none place-items-center rounded-full text-[10px] motion-safe:animate-pop",
                state === "allowed"
                  ? `bg-[color-mix(in_oklab,var(--success)_14%,var(--panel))] ${AI_TINT.success}`
                  : `bg-[color-mix(in_oklab,var(--destructive)_14%,var(--panel))] ${AI_TINT.danger}`,
              )}
              aria-hidden="true"
            >
              <Mark is={state === "allowed" ? "check" : "x"} />
            </span>
            <span className="flex-none font-medium text-foreground">
              {state === "allowed" ? allowedLabel : deniedLabel}
            </span>
            {tool && (
              <span className="min-w-0 truncate font-mono text-meta" data-tip={tool} data-tip-cut="">
                {tool}
              </span>
            )}
          </span>
        )}
      </output>
    </section>
  )
}
