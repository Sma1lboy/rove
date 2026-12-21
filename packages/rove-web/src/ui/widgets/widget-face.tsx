import type {
  WidgetFace as Face,
  WidgetColors,
  WidgetItem,
  WidgetNode,
  WidgetSize,
  WidgetSymbolName,
  WidgetTextSize,
  WidgetTone,
  WidgetValues,
} from "@sma1lboy/rove-mod-sdk/contract"
import { cn } from "@sma1lboy/rove-ui/cn.ts"
import { Icon, type IconName, type IconSize } from "@sma1lboy/rove-ui/icon.tsx"
import type { CSSProperties } from "react"
import { type Locale, t, useLocale } from "../../i18n/index.ts"

const FRAME: Record<WidgetSize, string> = {
  small: "size-40 rounded-[22px] bg-card p-4 text-foreground shadow-dialog",
  medium: "h-40 w-full max-w-85 rounded-[22px] bg-card p-4 text-foreground shadow-dialog",
  large: "h-89 w-full max-w-85 rounded-[22px] bg-card p-4 text-foreground shadow-dialog",
  lock: "w-45 rounded-md bg-foreground/80 px-3 py-2 text-background",
}

const POINTS: Record<WidgetTextSize, number> = { small: 12, body: 14, title: 18, large: 36 }
const NOTE = { fontSize: 12 }
const FOOT = { fontSize: 11 }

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
  mail: "mail",
  chat: "message-circle",
  pin: "map-pin",
  trophy: "trophy",
}

const ICON_SIZE: Record<WidgetTextSize, IconSize> = { small: "xs", body: "sm", title: "lg", large: "xl" }
const GAP = ["gap-0", "gap-1", "gap-2", "gap-4"] as const
const ALIGN = { start: "items-start", center: "items-center", end: "items-end" } as const
const FILL = {
  soft: "rounded-lg bg-current/12 p-2.5",
  solid: "rounded-lg bg-card p-2.5 text-foreground",
} as const
const MAX_DOTS = 42
const DAY_MS = 86_400_000

function painted({ background, text, accent }: WidgetColors): CSSProperties {
  const mix = (share: number) => `color-mix(in srgb, ${text} ${share}%, ${background})`
  return {
    "--surface": background,
    "--ink": text,
    "--accent": accent,
    "--muted": mix(75),
    "--subtle": mix(75),
    "--line": mix(22),
  } as CSSProperties
}

const swapped = ({ background, text }: WidgetColors): WidgetColors => ({
  background: text,
  text: background,
  accent: background,
})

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
  readonly colors?: WidgetColors
  readonly locale: Locale
  readonly now: number
}

const num = (values: WidgetValues, name: string): number => Number(values[name] ?? 0)

function Measured({ value, unit, big }: { value: string | number; unit?: string; big: boolean }) {
  return (
    <>
      <span className={cn("tabular-nums", big && "font-semibold")}>
        {typeof value === "number" ? value.toLocaleString() : value}
      </span>
      {unit && (
        <span
          className={cn(!unit.startsWith("%") && "ml-1", big && "font-normal text-muted-foreground")}
          style={big ? { fontSize: POINTS.body } : undefined}
        >
          {unit}
        </span>
      )}
    </>
  )
}

function Progress({
  node,
  draw,
  inRow,
}: { node: Extract<WidgetNode, { type: "progress" }>; draw: Drawing; inRow: boolean }) {
  const max = typeof node.max === "number" ? node.max : num(draw.values, node.max)
  const share = max > 0 ? Math.min(1, Math.max(0, num(draw.values, node.value) / max)) : 0
  const tone = draw.lock ? "" : TONE[node.tone ?? "accent"]
  if (node.shape === "dots") {
    const dots = Math.min(MAX_DOTS, Math.max(0, Math.round(max)))
    return (
      <span className={cn("grid w-40 grid-cols-7 gap-1.5", tone)}>
        {Array.from({ length: dots }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a dot is its place
          <span key={i} className={cn("aspect-square rounded-full bg-current", i >= share * dots && "opacity-25")} />
        ))}
      </span>
    )
  }
  if (node.shape !== "ring")
    return (
      <span className={cn("block h-1.5 overflow-hidden rounded-full bg-current/15", inRow ? "flex-1" : "w-full", tone)}>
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
          <span className="font-semibold tabular-nums" style={{ fontSize: 21 }}>
            {num(draw.values, node.label).toLocaleString()}
          </span>
          {node.unit && (
            <span className="text-muted-foreground" style={{ fontSize: 10 }}>
              {node.unit}
            </span>
          )}
        </span>
      )}
    </span>
  )
}

const MARKER = { dot: "size-1.5 bg-primary", circle: "size-3.5 border-[1.5px] border-primary", none: "hidden" } as const

function List({
  node,
  items,
  inRow,
}: { node: Extract<WidgetNode, { type: "list" }>; items: readonly WidgetItem[]; inRow: boolean }) {
  const end = node.note === "end"
  return (
    <span
      className={cn("flex min-w-0 flex-col gap-1.5 leading-tight", inRow ? "flex-1" : "w-full")}
      style={{ fontSize: POINTS.body }}
    >
      {items.slice(0, node.max ?? 3).map((item, i) => {
        const { text, note } = typeof item === "string" ? { text: item, note: undefined } : item
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: two things to do may share their words
          <span key={i} className={cn("flex min-w-0 gap-2", note && !end ? "items-baseline" : "items-center")}>
            <span className={cn("flex-none rounded-full", MARKER[node.marker ?? "dot"])} />
            <span className={cn("flex min-w-0 flex-1", end ? "items-baseline gap-2" : "flex-col")}>
              <span
                className={cn(node.lines === 2 ? "line-clamp-2" : "truncate", end && "flex-1", note && "font-semibold")}
              >
                {text}
              </span>
              {note && (
                <span className={cn("text-muted-foreground", end ? "flex-none" : "truncate")} style={NOTE}>
                  {note}
                </span>
              )}
            </span>
          </span>
        )
      })}
    </span>
  )
}

function Piece({
  node,
  draw,
  inRow = false,
  beside = false,
}: { node: WidgetNode; draw: Drawing; inRow?: boolean; beside?: boolean }) {
  const { values, lock, locale, now } = draw
  const styled = (tone?: WidgetTone, more?: string) =>
    cn("min-w-0 truncate leading-tight", !lock && tone && TONE[tone], more)
  const points = (size: WidgetTextSize = "body") => ({ fontSize: lock ? 15 : POINTS[size] })
  switch (node.type) {
    case "spacer":
      return <span className="flex-1" />
    case "divider":
      return <span className="min-h-px min-w-px flex-none self-stretch bg-border" />
    case "stack": {
      const row = node.direction === "row"
      const colors = node.fill === "solid" && !lock && draw.colors ? swapped(draw.colors) : undefined
      const inner = colors ? { ...draw, colors } : draw
      const panels = row && node.children.some((child) => child.type === "stack" && child.fill)
      return (
        <span
          className={cn(
            "flex min-w-0",
            row ? "w-full flex-row" : "flex-col",
            node.fill && !lock && cn(FILL[node.fill], inRow ? "flex-1" : "w-full"),
            beside && "flex-1",
            !row && node.children.some((child) => child.type === "spacer") && "w-full flex-1",
            GAP[node.gap ?? 1],
            ALIGN[node.align ?? (row ? "center" : "start")],
          )}
          style={colors && painted(colors)}
        >
          {node.children.map((child, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a layout's pieces have no identity but their place
            <Piece key={i} node={child} draw={inner} inRow={row} beside={panels} />
          ))}
        </span>
      )
    }
    case "text":
      return (
        <span
          className={styled(
            node.tone,
            cn(node.bold && "font-semibold", node.lines === 2 && "line-clamp-2 whitespace-normal"),
          )}
          style={points(node.size)}
        >
          {node.text ?? String(values[node.value ?? ""] ?? "")}
        </span>
      )
    case "metric":
      return (
        <span className={styled(node.tone)} style={points(node.size)}>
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
        <span className={styled(node.tone)} style={points(node.size)}>
          <Measured value={value} unit={node.unit} big={!lock && node.size === "large"} />
        </span>
      )
    }
    case "list": {
      const items = values[node.value]
      return <List node={node} items={Array.isArray(items) ? items : []} inRow={inRow} />
    }
    case "progress":
      return <Progress node={node} draw={draw} inRow={inRow} />
  }
}

export function WidgetFace({ face, size, at, now }: { face?: Face; size: WidgetSize; at?: number; now: number }) {
  const locale = useLocale()
  const node = face?.layouts[size]
  return (
    <div
      className={cn("flex min-w-0 flex-col gap-1 overflow-hidden font-sans", FRAME[size])}
      style={face?.colors && painted(face.colors)}
    >
      <div className={cn("flex min-h-0 flex-1 flex-col", size !== "lock" && "justify-center")}>
        {face && node && (
          <Piece node={node} draw={{ values: face.values, lock: size === "lock", colors: face.colors, locale, now }} />
        )}
      </div>
      <span
        className={cn(size === "lock" ? "opacity-70" : "text-subtle-foreground")}
        style={size === "lock" ? NOTE : FOOT}
      >
        {at === undefined ? t("settings.widgets.never") : t("settings.widgets.syncedAt", { time: clock(at, locale) })}
      </span>
    </div>
  )
}
