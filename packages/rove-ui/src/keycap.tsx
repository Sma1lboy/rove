import type { ReactNode } from "react"
import { cn } from "./cn"
import { Mark } from "./glyph"

const CAP =
  "group/cap relative inline-flex flex-none items-stretch rounded-item border-hairline font-mono text-meta font-medium transition-[color,background-color,border-color] duration-120 ease-out motion-reduce:transition-none has-[:focus-visible]:outline-1 has-[:focus-visible]:outline-offset-1 has-[:focus-visible]:outline-ring"
const TONE = {
  idle: "border-transparent bg-secondary text-foreground hover:bg-selected",
  changed: "border-transparent bg-primary/12 text-primary hover:bg-primary/18",
  empty: "border-transparent bg-secondary/55 text-subtle-foreground hover:bg-secondary hover:text-foreground",
  active: "border-ring bg-panel text-primary",
} as const

const REMOVE =
  "absolute -top-1.5 -right-1.5 flex size-4 cursor-pointer items-center justify-center rounded-control bg-raised p-0 leading-none text-subtle-foreground shadow-knob transition-[color,opacity,scale] duration-120 ease-out hover:text-destructive active:scale-92 motion-reduce:transition-none motion-reduce:active:scale-none focus-visible:outline-1 focus-visible:outline-ring focus-visible:opacity-100 group-hover/cap:opacity-100 touch:size-5 touch:opacity-100 touch:after:absolute touch:after:-inset-2.5 touch:after:content-['']"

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
        className="min-h-6.5 cursor-pointer px-2.5 outline-none touch:min-h-10"
        onClick={props.onPress}
      >
        {props.children}
      </button>
      {props.onRemove && (
        <button
          type="button"
          aria-label={props.removeLabel}
          className={cn(REMOVE, !props.removeShown && "opacity-0")}
          onClick={props.onRemove}
        >
          <Mark is="close" />
        </button>
      )}
    </span>
  )
}
