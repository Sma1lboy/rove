import type {
  WidgetFace as Face,
  WidgetNode,
  WidgetSize,
  WidgetSymbolName,
  WidgetTextSize,
  WidgetTone,
  WidgetValues,
} from "@sma1lboy/rove-mod-sdk/contract"
import { type Locale, t, useLocale } from "../../i18n/index.ts"
import { cn } from "../cn.ts"
import { Icon, type IconName, type IconSize } from "../icon.tsx"

const FRAME: Record<WidgetSize, string> = {
  small: "size-40 rounded-[22px] bg-card p-4 text-foreground shadow-dialog",
  medium: "h-40 w-full max-w-85 rounded-[22px] bg-card p-4 text-foreground shadow-dialog",
  lock: "w-45 rounded-md bg-foreground/80 px-3 py-2 text-background",
}

const TEXT: Record<WidgetTextSize, string> = {
  small: "text-meta",
  body: "text-body",
  title: "text-title",
  large: "text-display",
}

const TONE: Record<WidgetTone, string> = {
  accent: "text-primary",
  muted: "text-muted-foreground",
  success: "text-success",
  warning: "text-warning",
  error: "text-destructive",
}

const ICON: Record<WidgetSymbolName, IconName> = {
  check: "check",
  star: "star-filled",
  heart: "heart-filled",
  bell: "bell",
  calendar: "calendar",
  clock: "clock",
  drop: "droplet",
  leaf: "leaf",
  flame: "flame",
  run: "run",
  book: "book",
  cart: "shopping-cart",
  gift: "gift",
}

const ICON_SIZE: Record<WidgetTextSize, IconSize> = { small: "xs", body: "sm", title: "lg", large: "xl" }
const GAP = ["gap-0", "gap-1", "gap-2", "gap-4"] as const
const ALIGN = { start: "items-start", center: "items-center", end: "items-end" } as const
const DAY_MS = 86_400_000

const midnight = (ms: number): number => new Date(ms).setHours(0, 0, 0, 0)
export const daysLeft = (date: number, now: number): number => Math.round((midnight(date) - midnight(now)) / DAY_MS)
export const clock = (ms: number, locale: Locale): string =>
  new Date(ms).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", hour12: false })

function relative(ms: number, now: number, locale: Locale): string {
  const minutes = Math.round((ms - now) / 60_000)
  const words = new Intl.RelativeTimeFormat(locale, { numeric: "auto" })
  if (Math.abs(minutes) < 60) return words.format(minutes, "minute")
  if (Math.abs(minutes) < 1440) return words.format(Math.round(minutes / 60), "hour")
  return words.format(daysLeft(ms, now), "day")
}

interface Drawing {
  readonly values: WidgetValues
  readonly lock: boolean
  readonly locale: Locale
  readonly now: number
}

const num = (values: WidgetValues, name: string): number => Number(values[name] ?? 0)

function Measured({ value, unit, big }: { value: string | number; unit?: string; big: boolean }) {
  return (
    <>
      <span className={cn("tabular-nums", big && "font-semibold")}>{value}</span>
      {unit && <span className={cn("ml-1", big && "text-body font-normal text-muted-foreground")}>{unit}</span>}
    </>
  )
}

function Progress({ node, draw }: { node: Extract<WidgetNode, { type: "progress" }>; draw: Drawing }) {
  const max = typeof node.max === "number" ? node.max : num(draw.values, node.max)
  const share = max > 0 ? Math.min(1, Math.max(0, num(draw.values, node.value) / max)) : 0
  const tone = draw.lock ? "" : TONE[node.tone ?? "accent"]
  if (node.shape !== "ring")
    return (
      <span className={cn("block h-1.5 w-full overflow-hidden rounded-full bg-current/15", tone)}>
        <span className="block h-full rounded-full bg-current" style={{ width: `${share * 100}%` }} />
      </span>
    )
  return (
    <span className={cn("relative grid size-19 flex-none place-items-center", tone)}>
      <svg viewBox="0 0 40 40" className="absolute inset-0 -rotate-90 fill-none stroke-current" aria-hidden="true">
        <circle cx="20" cy="20" r="17.5" strokeWidth="3.5" className="opacity-15" />
        <circle cx="20" cy="20" r="17.5" strokeWidth="3.5" pathLength="1" strokeDasharray={`${share} 1`} />
      </svg>
      {node.label && (
        <span className="flex flex-col items-center text-foreground">
          <span className="text-title font-semibold tabular-nums">{num(draw.values, node.label)}</span>
          {node.unit && <span className="text-meta text-muted-foreground">{node.unit}</span>}
        </span>
      )}
    </span>
  )
}

function Piece({ node, draw }: { node: WidgetNode; draw: Drawing }) {
  const { values, lock, locale, now } = draw
  const styled = (size: WidgetTextSize, tone?: WidgetTone, more?: string) =>
    cn("min-w-0 truncate", lock ? "text-body" : TEXT[size], !lock && tone && TONE[tone], more)
  switch (node.type) {
    case "spacer":
      return <span className="flex-1" />
    case "divider":
      return <span className="min-h-px min-w-px flex-none self-stretch bg-border" />
    case "stack": {
      const row = node.direction === "row"
      return (
        <span
          className={cn(
            "flex min-w-0",
            row ? "w-full flex-row" : "flex-col",
            GAP[node.gap ?? 1],
            ALIGN[node.align ?? (row ? "center" : "start")],
          )}
        >
          {node.children.map((child, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a layout's pieces have no identity but their place
            <Piece key={i} node={child} draw={draw} />
          ))}
        </span>
      )
    }
    case "text":
      return (
        <span className={styled(node.size ?? "body", node.tone, node.bold ? "font-semibold" : "")}>
          {node.text ?? String(values[node.value ?? ""] ?? "")}
        </span>
      )
    case "metric":
      return (
        <span className={styled(node.size ?? "body", node.tone)}>
          <Measured value={num(values, node.value)} unit={node.unit} big={!lock && node.size === "large"} />
        </span>
      )
    case "symbol":
      return (
        <span className={cn("flex-none", !lock && node.tone && TONE[node.tone])}>
          <Icon name={ICON[node.name]} size={ICON_SIZE[node.size ?? "body"]} />
        </span>
      )
    case "date": {
      const at = num(values, node.value)
      const style = node.style ?? "relative"
      const value =
        style === "days"
          ? daysLeft(at, now)
          : style === "date"
            ? new Date(at).toLocaleDateString(locale, { month: "short", day: "numeric" })
            : style === "time"
              ? clock(at, locale)
              : relative(at, now, locale)
      return (
        <span className={styled(node.size ?? "body", node.tone)}>
          <Measured value={value} unit={node.unit} big={!lock && node.size === "large"} />
        </span>
      )
    }
    case "list": {
      const items = values[node.value]
      return (
        <span className="flex min-w-0 flex-col gap-1.5 text-body">
          {(Array.isArray(items) ? items : []).slice(0, node.max ?? 3).map((item, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: two things to do may share their words
            <span key={i} className="flex min-w-0 items-center gap-2">
              <span className="size-1.5 flex-none rounded-full bg-primary" />
              <span className="truncate">{item}</span>
            </span>
          ))}
        </span>
      )
    }
    case "progress":
      return <Progress node={node} draw={draw} />
  }
}

export function WidgetFace({ face, size, at, now }: { face?: Face; size: WidgetSize; at?: number; now: number }) {
  const locale = useLocale()
  const node = face?.layouts[size]
  return (
    <div className={cn("flex min-w-0 flex-col gap-1 overflow-hidden font-sans", FRAME[size])}>
      <div className={cn("flex min-h-0 flex-1 flex-col", size !== "lock" && "justify-center")}>
        {face && node && <Piece node={node} draw={{ values: face.values, lock: size === "lock", locale, now }} />}
      </div>
      <span className={cn("text-meta", size === "lock" ? "opacity-70" : "text-subtle-foreground")}>
        {at === undefined ? t("settings.widgets.never") : t("settings.widgets.syncedAt", { time: clock(at, locale) })}
      </span>
    </div>
  )
}
