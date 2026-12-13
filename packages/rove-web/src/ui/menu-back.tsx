import type { ReactNode } from "react"
import { Chevron } from "./chevron.tsx"
import { RULE } from "./composer.ts"

const BACK_ROW =
  "group/back flex w-full min-w-0 items-center gap-1.5 rounded-[calc(var(--radius)-6px)] px-2 py-1 text-left font-medium text-foreground touch:py-2.5 w-narrow:min-h-11 w-narrow:gap-2 w-narrow:rounded-sm w-narrow:py-2 w-narrow:font-sans w-narrow:text-body w-narrow:font-semibold transition-[color,background-color,scale] duration-120 ease-out hover:bg-accent active:scale-97 active:bg-accent focus-visible:outline-1 focus-visible:outline-ring motion-reduce:transition-none motion-reduce:active:scale-none"

const BACK_CHEVRON =
  "rotate-90 -ml-0.75 text-muted-foreground group-hover/back:-translate-x-0.5 group-hover/back:text-foreground motion-reduce:group-hover/back:translate-x-0"

export function MenuBackRow(props: {
  readonly label: string
  readonly trail?: ReactNode
  readonly title?: string
  readonly ruled?: boolean
  readonly onHover?: () => void
  readonly onClick: () => void
}) {
  return (
    <>
      <button
        type="button"
        className={BACK_ROW}
        tabIndex={-1}
        title={props.title}
        onMouseMove={props.onHover}
        onClick={props.onClick}
      >
        <Chevron className={BACK_CHEVRON} />
        <span className={props.trail ? "flex-none whitespace-nowrap" : "min-w-0 truncate"}>{props.label}</span>
        {props.trail}
      </button>
      {props.ruled !== false && <div className={RULE} />}
    </>
  )
}
