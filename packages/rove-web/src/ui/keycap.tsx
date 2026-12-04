import type { ReactNode } from "react"
import { cn } from "./cn.ts"
import { Mark } from "./glyph.tsx"

const CAP =
  "group/cap relative inline-flex flex-none items-stretch rounded-sm border-hairline bg-surface font-mono text-meta has-[:focus-visible]:outline-1 has-[:focus-visible]:outline-offset-1 has-[:focus-visible]:outline-focus"
const TONE = {
  idle: "border-line text-ink hover:border-line-active",
  changed: "border-line text-accent hover:border-line-active",
  empty: "border-dashed border-line text-subtle hover:border-line-active",
  active: "border-accent text-accent",
} as const

const REMOVE =
  "absolute -top-1.5 -right-1.5 flex size-4 cursor-pointer items-center justify-center rounded-full border-hairline border-line bg-paper p-0 leading-none text-subtle hover:border-line-active hover:text-error focus-visible:opacity-100 group-hover/cap:opacity-100 touch:size-5 touch:opacity-100 touch:after:absolute touch:after:-inset-2.5 touch:after:content-['']"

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
      <button type="button" aria-label={props.label} className="px-2 py-1 touch:min-h-10" onClick={props.onPress}>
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
