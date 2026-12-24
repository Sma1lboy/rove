import { Icon, type IconName } from "@sma1lboy/rove-ui/icon.tsx"
import type { ComponentProps, MouseEvent, ReactNode } from "react"
import { isTouch } from "../../keys/key-hints.ts"
import { type MenuItem, menu } from "../../ui.ts"
import {
  DOC_BUBBLE_TOOL,
  DOC_BUBBLE_WORDS,
  DOC_GROUP,
  DOC_MODE,
  DOC_ROUND,
  DOC_TOOL,
  DOC_TOP,
  DOC_TOP_REST,
  DOC_WORDS,
} from "./doc-paper.ts"

const LOOK = {
  tool: DOC_TOOL,
  round: DOC_ROUND,
  words: DOC_WORDS,
  mode: DOC_MODE,
  bubble: DOC_BUBBLE_TOOL,
  bubbleWords: DOC_BUBBLE_WORDS,
} as const

export function DocTool({
  look = "tool",
  icon,
  label,
  text,
  menu: opens,
  on,
  ...rest
}: {
  look?: keyof typeof LOOK
  icon?: IconName
  label: string
  text?: string
  menu?: boolean
  on?: boolean
} & Pick<ComponentProps<"button">, "disabled" | "onClick" | "aria-current">) {
  return (
    <button
      type="button"
      className={LOOK[look]}
      aria-label={label}
      title={label}
      aria-haspopup={opens ? "menu" : undefined}
      aria-pressed={on}
      {...rest}
    >
      {icon && <Icon name={icon} size="md" />}
      {text && <span>{text}</span>}
      {opens && (look === "mode" || text) && <Icon name="chevron-down" size="xs" />}
    </button>
  )
}

export const DocGroup = ({ label, children }: { label?: string; children: ReactNode }) => (
  <div className={DOC_GROUP} role={label ? "toolbar" : undefined} aria-label={label}>
    {children}
  </div>
)

export const DocTop = ({ children, trail }: { children: ReactNode; trail?: ReactNode }) => (
  <div className={DOC_TOP} data-doc-top="" onMouseDown={(e) => e.preventDefault()}>
    {children}
    <span className={DOC_TOP_REST} />
    {trail}
  </div>
)

export function openBelow(e: MouseEvent<HTMLElement>, items: MenuItem[]): void {
  const target = e.currentTarget
  const box = target.getBoundingClientRect()
  const writing = document.activeElement
  const keepFocus = isTouch() && writing instanceof HTMLElement && writing.isContentEditable
  menu.set({ x: box.left, y: box.bottom + 4, target, items, fromKeyboard: e.detail === 0, keepFocus })
}
