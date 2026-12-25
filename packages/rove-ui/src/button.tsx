import { Children, type ComponentProps, type ReactNode } from "react"
import { cn } from "./cn"
import { CONTROL_FILL, EASE_COLORS, TOOLBAR_HEIGHT, iconButton } from "./recipes"

const BUTTON_FRAME = `inline-flex items-center justify-center rounded-control border-hairline text-center font-sans text-meta font-medium not-italic normal-nums no-underline ${EASE_COLORS} active:scale-97 motion-reduce:active:scale-none disabled:cursor-default disabled:opacity-50 touch:min-h-10 focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-ring`

const TONE = {
  primary: "border-transparent bg-primary text-primary-foreground hover:bg-primary/88",
  danger: "border-transparent bg-destructive text-background hover:bg-destructive/88",
  neutral: `${CONTROL_FILL} text-foreground`,
  ink: "border-transparent bg-foreground text-background hover:bg-foreground/88",
  raised: "border-transparent bg-panel text-foreground hover:bg-secondary",
  dangerQuiet: "border-transparent bg-destructive/10 text-destructive hover:bg-destructive/16",
} as const
const SIZE = {
  sm: "min-h-6 px-2.5 py-0.5",
  md: "min-h-7 px-3.5 py-1",
  lg: `${TOOLBAR_HEIGHT} px-4 py-1`,
  xl: "min-h-10 px-5 py-1.5 text-title",
} as const

export type ButtonTone = keyof typeof TONE
export type ButtonSize = keyof typeof SIZE

export const buttonClass = ({ tone = "neutral", size = "md" }: { tone?: ButtonTone; size?: ButtonSize } = {}): string =>
  `${BUTTON_FRAME} ${TONE[tone]} ${SIZE[size]}`

const VARIANT = {
  link: "link text-primary hover:underline",
  linkDanger: "link text-destructive hover:underline",
  floating:
    "whitespace-nowrap rounded-control border-hairline border-border bg-popover px-2.5 py-0.5 font-sans text-meta text-foreground shadow-popover",
  row: "",
  pill: "transition-colors duration-120 motion-reduce:transition-none inline-flex flex-none items-center gap-1.5 whitespace-nowrap font-sans text-meta text-muted-foreground hover:text-foreground aria-[current=true]:text-primary",
  mention:
    "transition-colors duration-120 motion-reduce:transition-none inline-flex max-w-full items-center gap-1.5 rounded-xs bg-secondary px-1.5 align-bottom text-foreground hover:bg-accent hover:text-primary",
  icon: iconButton({ small: true }),
  iconOn: iconButton({ small: true, on: true }),
  pillDrop:
    "transition-colors duration-120 motion-reduce:transition-none grid size-5 place-items-center rounded-full bg-accent text-muted-foreground hover:text-foreground",
  pillSend: "grid size-5 place-items-center rounded-full bg-foreground text-background",
  card: "flex min-w-0 flex-col gap-1.5 rounded-item border-hairline p-1.5 text-left focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-ring",
} as const

const HIT = {
  roomy: "relative touch:after:absolute touch:after:content-[''] touch:after:-inset-x-1.5 touch:after:-inset-y-3",
  tight: "relative touch:after:absolute touch:after:content-[''] touch:after:-inset-x-0.75 touch:after:-inset-y-0.5",
  none: "",
} as const

export const ROOMY_HIT = HIT.roomy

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
  className,
  type = "button",
  children,
  ...rest
}: {
  variant?: keyof typeof VARIANT
  tone?: ButtonTone
  size?: ButtonSize
  hit?: keyof typeof HIT
} & ComponentProps<"button">) {
  const look = variant ? VARIANT[variant] : buttonClass({ tone, size: size ?? (h === "tight" ? "sm" : "md") })
  const hit = h ?? (variant === "link" || variant === "pill" ? "roomy" : "none")
  return (
    <button type={type} className={cn(look, HIT[hit], className)} {...rest}>
      {variant ? children : capCentred(children)}
    </button>
  )
}
