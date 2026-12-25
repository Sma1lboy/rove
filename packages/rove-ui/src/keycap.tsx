import type { ReactNode } from "react"
import { cn } from "./cn"
import { Mark } from "./glyph"

const CAP =
  "group/cap relative inline-flex min-h-7 flex-none items-stretch rounded-[calc(var(--radius-item)-4px)] touch:min-h-10 border-hairline font-mono text-meta font-medium transition-[color,background-color,border-color] duration-120 ease-out motion-reduce:transition-none has-[:focus-visible]:outline-1 has-[:focus-visible]:outline-offset-1 has-[:focus-visible]:outline-ring"
const TONE = {
  idle: "border-transparent bg-control text-foreground hover:bg-selected",
  changed:
    "border-transparent bg-[color-mix(in_oklab,var(--primary)_12%,var(--panel))] text-[color-mix(in_oklab,var(--primary)_85%,var(--foreground))] hover:bg-[color-mix(in_oklab,var(--primary)_18%,var(--panel))]",
  empty: "border-transparent bg-control/55 text-subtle-foreground hover:bg-control hover:text-foreground",
  active: "border-ring bg-panel text-primary",
} as const

const REMOVE =
  "absolute -top-2 -right-2 flex size-4 cursor-pointer items-center justify-center rounded-control bg-raised p-0 leading-none text-subtle-foreground shadow-knob transition-[color,opacity,scale] duration-120 ease-out hover:text-destructive active:scale-92 motion-reduce:transition-none motion-reduce:active:scale-none focus-visible:outline-1 focus-visible:outline-ring focus-visible:opacity-100 group-hover/cap:opacity-100 touch:size-5 touch:opacity-100 after:absolute after:-inset-1.5 after:content-[''] touch:after:-inset-2.5 [&_svg]:size-2.5"

export function Keycap(props: {
  tone?: keyof typeof TONE
  label: string
  onPress: () => void
  onRemove?: () => void
  removeLabel?: string
  removeShown?: boolean
  children: ReactNode
}) {
  return (
    <span className={cn(CAP, TONE[props.tone ?? "idle"])}>
      <button
        type="button"
        aria-label={props.label}
        className="cursor-pointer px-edge-3 outline-none"
        onClick={props.onPress}
      >
        {props.children}
      </button>
      {props.onRemove && (
        <button
          type="button"
          aria-label={props.removeLabel ?? `Remove ${props.label}`}
          className={cn(REMOVE, !props.removeShown && "opacity-0")}
          onClick={props.onRemove}
        >
          <Mark is="close" />
        </button>
      )}
    </span>
  )
}
