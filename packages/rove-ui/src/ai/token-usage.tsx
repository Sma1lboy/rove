import { ContextWedge } from "../chat-composer"
import { cn } from "../cn"
import { AI_TINT } from "./copy-button"

export interface UsagePart {
  readonly label: string
  readonly tokens: number
  readonly tone?: keyof typeof FILL
}

const FILL = {
  info: "bg-info",
  primary: "bg-primary",
  success: "bg-success",
  warning: "bg-warning",
  quiet: "bg-border-strong",
} as const
const ORDER = ["info", "primary", "success", "quiet"] as const

export function formatTokens(n: number): string {
  const short = (value: number, unit: string) => `${value >= 100 ? Math.round(value) : Number(value.toFixed(1))}${unit}`
  if (n < 1000) return String(Math.round(n))
  if (n < 999_950) return short(n / 1000, "k")
  return short(n / 1_000_000, "M")
}

const level = (share: number): "ok" | "warn" | "full" => (share >= 0.9 ? "full" : share >= 0.7 ? "warn" : "ok")
const TONE = { ok: "text-foreground", warn: AI_TINT.warning, full: AI_TINT.danger } as const

export function TokenUsage({
  used,
  limit,
  parts,
  cost,
  compact = false,
  title = "Context",
  usedLabel = (usedText, limitText) => `${usedText} of ${limitText} tokens`,
  warnLabel = "Getting full. Long answers may be cut short.",
  fullLabel = "Almost full. Start a new session or compact.",
  className,
}: {
  used: number
  limit: number
  parts?: readonly UsagePart[]
  cost?: string
  compact?: boolean
  title?: string
  usedLabel?: (used: string, limit: string) => string
  warnLabel?: string
  fullLabel?: string
  className?: string
}) {
  const share = limit > 0 ? Math.max(0, Math.min(1, used / limit)) : 0
  const percent = Math.round(share * 100)
  const at = level(share)
  const says = usedLabel(formatTokens(used), formatTokens(limit))
  if (compact)
    return (
      <span
        role="meter"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-label={title}
        title={`${title}: ${says}`}
        className={cn(
          "inline-flex h-7 flex-none items-center gap-1.5 rounded-control bg-control pr-2.5 pl-1.5 font-sans text-meta font-medium tabular-nums transition-colors duration-120 ease-out motion-reduce:transition-none [&_svg]:size-4",
          at === "ok" ? "text-muted-foreground" : TONE[at],
          className,
        )}
      >
        <ContextWedge percent={percent} />
        {percent}%
      </span>
    )
  const shown: readonly UsagePart[] = parts?.length ? parts : [{ label: title, tokens: used }]
  const single = shown.length === 1
  return (
    <section className={cn("flex min-w-0 flex-col gap-2 font-sans", className)} data-usage={at}>
      <div className="flex min-w-0 items-baseline gap-2">
        <h4
          className="m-0 min-w-0 truncate text-meta font-medium text-subtle-foreground"
          data-tip={title}
          data-tip-cut=""
        >
          {title}
        </h4>
        <span className="ml-auto flex-none text-meta text-subtle-foreground tabular-nums">{cost}</span>
      </div>
      <p className="m-0 flex min-w-0 flex-wrap items-baseline gap-x-2 text-body text-muted-foreground tabular-nums">
        <span
          className={cn(
            "text-display font-semibold transition-colors duration-120 motion-reduce:transition-none",
            TONE[at],
          )}
        >
          {percent}%
        </span>
        {says}
      </p>
      <div
        role="meter"
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={used}
        aria-label={says}
        className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-control"
      >
        {shown.map((part, i) => (
          <span
            key={part.label}
            className={cn(
              "h-full min-w-0 flex-none rounded-full transition-[width,background-color] duration-300 ease-snap motion-reduce:transition-none",
              single && at !== "ok"
                ? at === "full"
                  ? "bg-destructive"
                  : "bg-warning"
                : FILL[part.tone ?? ORDER[i % ORDER.length] ?? "quiet"],
            )}
            style={{ width: `${limit > 0 ? (Math.max(0, part.tokens) / limit) * 100 : 0}%` }}
          />
        ))}
      </div>
      {!single && (
        <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-meta text-muted-foreground">
          {shown.map((part, i) => (
            <li key={part.label} className="flex items-center gap-1.5">
              <i
                className={cn("size-2 flex-none rounded-full", FILL[part.tone ?? ORDER[i % ORDER.length] ?? "quiet"])}
              />
              {part.label}
              <span className="text-subtle-foreground tabular-nums">{formatTokens(part.tokens)}</span>
            </li>
          ))}
        </ul>
      )}
      {at !== "ok" && (
        <output className={cn("block text-meta motion-safe:animate-fade-in", TONE[at])}>
          {at === "full" ? fullLabel : warnLabel}
        </output>
      )}
    </section>
  )
}
