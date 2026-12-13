import type { ComponentProps } from "react"
import { cn } from "./cn.ts"
import { EASE_COLORS } from "./motion.tsx"
import { iconButton } from "./panel.ts"
import { TOOLBAR_HEIGHT } from "./toolbar.ts"

const BUTTON_FRAME = `inline-flex items-center justify-center rounded-sm border-hairline text-center font-sans text-meta not-italic normal-nums no-underline ${EASE_COLORS} active:scale-97 motion-reduce:active:scale-none disabled:cursor-default disabled:opacity-50 touch:min-h-10 focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-focus`

const ROOMY = "px-3.5 py-1.5"
const SURFACE = `${BUTTON_FRAME} border-line bg-inset hover:border-line-active hover:bg-menu`
const ACTION = `${SURFACE} ${ROOMY}`

export const buttonClass = ({
  danger = false,
  secondary = false,
}: { danger?: boolean; secondary?: boolean } = {}): string =>
  secondary
    ? `${ACTION} text-ink`
    : `${BUTTON_FRAME} ${ROOMY} border-transparent font-semibold text-paper ${danger ? "bg-error" : "bg-accent"}`

const VARIANT = {
  link: "link text-accent hover:underline",
  linkDanger: "link text-error hover:underline",
  filled: buttonClass(),
  danger: buttonClass({ danger: true }),
  action: buttonClass({ secondary: true }),
  actionDanger: `${ACTION} text-error`,
  toolbar: `${SURFACE} ${TOOLBAR_HEIGHT} px-2.5 py-1 text-ink`,
  compact: `${SURFACE} px-2 py-0.5 text-ink`,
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

export function Button({
  variant: v,
  hit: h,
  className,
  type = "button",
  ...rest
}: { variant?: keyof typeof VARIANT; hit?: keyof typeof HIT } & ComponentProps<"button">) {
  const variant = v ?? (h === "tight" ? "compact" : "action")
  const hit = h ?? (variant === "link" ? "roomy" : "none")
  return <button type={type} className={cn(VARIANT[variant], HIT[hit], className)} {...rest} />
}
