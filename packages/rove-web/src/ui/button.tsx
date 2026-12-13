import { Children, type ComponentProps, type ReactNode } from "react"
import { cn } from "./cn.ts"
import { EASE_COLORS } from "./motion.tsx"
import { iconButton } from "./panel.ts"
import { TOOLBAR_HEIGHT } from "./toolbar.ts"

const BUTTON_FRAME = `inline-flex items-center justify-center rounded-sm border-hairline text-center font-sans text-meta not-italic normal-nums no-underline ${EASE_COLORS} active:scale-97 motion-reduce:active:scale-none disabled:cursor-default disabled:opacity-50 touch:min-h-10 focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-focus`

const SURFACE = "border-line bg-inset hover:border-line-active hover:bg-menu"
const TONE = {
  primary: "border-transparent bg-accent font-semibold text-paper",
  danger: "border-transparent bg-error font-semibold text-paper",
  neutral: `${SURFACE} text-ink`,
  dangerQuiet: `${SURFACE} text-error`,
} as const
const SIZE = {
  sm: "min-h-6 px-2 py-0.5",
  md: "min-h-7 px-3.5 py-1",
  lg: `${TOOLBAR_HEIGHT} px-2.5 py-1`,
} as const

export type ButtonTone = keyof typeof TONE
export type ButtonSize = keyof typeof SIZE

export const buttonClass = ({ tone = "neutral", size = "md" }: { tone?: ButtonTone; size?: ButtonSize } = {}): string =>
  `${BUTTON_FRAME} ${TONE[tone]} ${SIZE[size]}`

const VARIANT = {
  link: "link text-accent hover:underline",
  linkDanger: "link text-error hover:underline",
  floating:
    "whitespace-nowrap rounded-sm border-hairline border-line-active bg-float px-2 py-0.5 font-mono text-meta text-ink shadow-popover",
  row: "",
  pill: "transition-colors duration-120 motion-reduce:transition-none inline-flex flex-none items-center gap-1.5 whitespace-nowrap font-mono text-meta text-muted hover:text-ink aria-[current=true]:text-accent",
  mention:
    "transition-colors duration-120 motion-reduce:transition-none inline-flex max-w-full items-center gap-1.5 rounded-xs bg-inset px-1.5 align-bottom text-ink hover:bg-hover hover:text-accent",
  icon: iconButton({ small: true }),
  iconOn: iconButton({ small: true, on: true }),
  pillDrop:
    "transition-colors duration-120 motion-reduce:transition-none grid size-5 place-items-center rounded-full bg-hover text-muted hover:text-ink",
  pillSend: "grid size-5 place-items-center rounded-full bg-ink text-paper",
  card: "flex min-w-0 flex-col gap-1.5 rounded-sm border-hairline p-1.5 text-left focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-focus",
} as const

const HIT = {
  roomy: "relative touch:after:absolute touch:after:content-[''] touch:after:-inset-x-1.5 touch:after:-inset-y-3",
  tight: "relative touch:after:absolute touch:after:content-[''] touch:after:-inset-x-0.75 touch:after:-inset-y-0.5",
  none: "",
} as const

const CAP_CENTRED = "[text-box:trim-both_cap_alphabetic]"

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
  const hit = h ?? (variant === "link" ? "roomy" : "none")
  return (
    <button type={type} className={cn(look, HIT[hit], className)} {...rest}>
      {variant ? children : capCentred(children)}
    </button>
  )
}
