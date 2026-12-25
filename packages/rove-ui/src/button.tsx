import { Children, type ComponentProps, type ReactNode } from "react"
import { cn } from "./cn"
import { Dots } from "./dots"
import { CONTROL_FILL, EASE_COLORS, TOOLBAR_HEIGHT, iconButton } from "./recipes"

const FOCUS = "focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-ring"
const ICON_ONLY = "has-[>svg:only-child]:aspect-square has-[>svg:only-child]:rounded-full has-[>svg:only-child]:px-0"
const BUTTON_FRAME = `inline-flex cursor-pointer items-center justify-center rounded-control border-hairline text-center font-sans text-meta font-medium not-italic normal-nums no-underline ${EASE_COLORS} not-disabled:active:scale-97 motion-reduce:not-disabled:active:scale-none disabled:cursor-default disabled:opacity-50 touch:min-h-10 ${FOCUS}`

const TONE = {
  primary:
    "border-transparent bg-primary text-primary-foreground not-disabled:hover:bg-[color-mix(in_oklab,var(--primary)_88%,var(--foreground))]",
  danger:
    "border-transparent bg-destructive text-background not-disabled:hover:bg-[color-mix(in_oklab,var(--destructive)_88%,var(--foreground))]",
  neutral: `${CONTROL_FILL} text-foreground disabled:hover:bg-control`,
  ink: "border-transparent bg-foreground text-background not-disabled:hover:bg-foreground/88",
  raised: "border-transparent bg-panel text-foreground not-disabled:hover:bg-selected",
  dangerQuiet:
    "border-transparent bg-[color-mix(in_oklab,var(--destructive)_10%,var(--panel))] text-[color-mix(in_oklab,var(--destructive)_85%,var(--foreground))] not-disabled:hover:bg-[color-mix(in_oklab,var(--destructive)_16%,var(--panel))]",
} as const
const SIZE = {
  sm: "min-h-6 gap-1 px-2 py-0 touch:px-3",
  md: "min-h-7 gap-1 px-3 py-1",
  lg: `${TOOLBAR_HEIGHT} gap-1 px-4 py-1`,
  xl: "min-h-10 gap-2 px-5 py-1 text-title touch:min-h-11 narrow:min-h-11",
} as const

export type ButtonTone = keyof typeof TONE
export type ButtonSize = keyof typeof SIZE

export const buttonClass = ({ tone = "neutral", size = "md" }: { tone?: ButtonTone; size?: ButtonSize } = {}): string =>
  `${BUTTON_FRAME} ${TONE[tone]} ${SIZE[size]}`

const VARIANT = {
  link: "link text-[color-mix(in_oklab,var(--primary)_85%,var(--foreground))] hover:underline",
  linkDanger: "link text-destructive hover:underline",
  floating:
    "whitespace-nowrap rounded-control border-hairline border-border/60 bg-popover px-3 py-1 font-sans text-meta font-medium text-foreground shadow-popover",
  row: "",
  pill: "transition-colors duration-120 motion-reduce:transition-none inline-flex flex-none items-center gap-1 whitespace-nowrap font-sans text-meta text-muted-foreground hover:text-foreground aria-[current=true]:text-[color-mix(in_oklab,var(--primary)_85%,var(--foreground))]",
  mention:
    "transition-colors duration-120 motion-reduce:transition-none inline-flex max-w-full items-center gap-1 rounded-control bg-control px-2 align-bottom text-foreground hover:bg-accent hover:text-[color-mix(in_oklab,var(--primary)_85%,var(--foreground))]",
  icon: `${iconButton({ small: true })} ${FOCUS}`,
  iconOn: `${iconButton({ small: true, on: true })} ${FOCUS}`,
  pillDrop:
    "transition-colors duration-120 motion-reduce:transition-none grid size-5 place-items-center rounded-full bg-accent text-muted-foreground hover:text-foreground",
  pillSend: "grid size-5 place-items-center rounded-full bg-foreground text-background",
  card: `flex min-w-0 flex-col gap-1 rounded-item border-hairline p-edge-1 text-left ${FOCUS}`,
} as const

const HIT = {
  roomy: "relative touch:after:absolute touch:after:content-[''] touch:after:-inset-x-1.5 touch:after:-inset-y-3",
  tight: "relative touch:after:absolute touch:after:content-[''] touch:after:-inset-x-0.75 touch:after:-inset-y-0.5",
  none: "",
} as const

export const ROOMY_HIT = HIT.roomy

const BUSY =
  "relative cursor-default! not-disabled:active:scale-100! [&>:not([data-busy])]:[animation:fade-out_120ms_ease-in_300ms_forwards]"
const BUSY_MARK = "absolute inset-0 grid place-items-center [animation:fade-in_140ms_ease-out_300ms_backwards]"

export const CAP_CENTRED = "[text-box:trim-both_cap_alphabetic]"

function capCentred(children: ReactNode): ReactNode[] {
  const out: ReactNode[] = []
  let text = ""
  const flush = () => {
    if (text.trim())
      out.push(
        <span key={`text-${out.length}`} className={CAP_CENTRED}>
          {text}
        </span>,
      )
    text = ""
  }
  for (const child of Children.toArray(children)) {
    if (typeof child === "string" || typeof child === "number") text += child
    else {
      flush()
      out.push(child)
    }
  }
  flush()
  return out
}

export function Button({
  variant,
  tone,
  size,
  hit: h,
  busy = false,
  className,
  type = "button",
  children,
  onClick,
  ...rest
}: {
  variant?: keyof typeof VARIANT
  tone?: ButtonTone
  size?: ButtonSize
  hit?: keyof typeof HIT
  busy?: boolean
} & ComponentProps<"button">) {
  const look = variant ? VARIANT[variant] : buttonClass({ tone, size: size ?? (h === "tight" ? "sm" : "md") })
  const hit = h ?? (variant === "link" || variant === "pill" ? "roomy" : "none")
  return (
    <button
      type={type}
      aria-busy={busy || undefined}
      className={cn(look, !variant && ICON_ONLY, HIT[hit], busy && !variant && BUSY, className)}
      onClick={(e) => (busy ? e.preventDefault() : onClick?.(e))}
      {...rest}
    >
      {variant ? children : capCentred(children)}
      {busy && !variant && (
        <span data-busy="" className={BUSY_MARK}>
          <Dots />
        </span>
      )}
    </button>
  )
}
