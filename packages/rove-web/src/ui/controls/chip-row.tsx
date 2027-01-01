import { type KeyboardEvent, type ReactNode, type Ref, useRef } from "react"
import { CHIPS_ROW, chipClass } from "./form.ts"

export interface Chip<T extends string = string> {
  readonly id: T
  readonly label: string
  readonly title?: string
  readonly dim?: boolean
  readonly body?: ReactNode
}

const STEP: Record<"row" | "column", Record<string, 1 | -1>> = {
  row: { ArrowRight: 1, l: 1, ArrowLeft: -1, h: -1 },
  column: { ArrowDown: 1, ArrowUp: -1 },
}

export function ChipRow<T extends string>(props: {
  label: string
  field?: string
  choices: readonly Chip<T>[]
  value: T
  flow?: keyof typeof STEP
  stacked?: boolean
  look?: { readonly row: string; readonly chip: string }
  tail?: ReactNode
  chosenRef?: Ref<HTMLButtonElement>
  onChange: (id: T) => void
  onEnter?: () => void
}) {
  const root = useRef<HTMLDivElement>(null)
  const current = useRef(props.value)
  current.current = props.value
  const at = props.choices.findIndex((c) => c.id === props.value)
  const pick = (id: T) => id !== current.current && props.onChange(id)
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || props.choices.length === 0) return
    const step = STEP[props.flow ?? "row"][e.key]
    if (step) {
      const from = props.choices.findIndex((c) => c.id === current.current)
      const next = props.choices[(from + step + props.choices.length) % props.choices.length]
      if (next) {
        pick(next.id)
        current.current = next.id
        requestAnimationFrame(() => root.current?.querySelector<HTMLElement>("[aria-checked=true]")?.focus())
      }
    } else if (e.key === "Enter" && props.onEnter) props.onEnter()
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  return (
    <div
      ref={root}
      role="radiogroup"
      className={props.look?.row ?? `${CHIPS_ROW} ${props.stacked ? "flex-col items-start" : ""}`}
      aria-label={props.label}
      data-field={props.field}
      onKeyDown={onKeyDown}
    >
      {props.choices.map((chip, i) => {
        const on = i === at
        const stop = i === Math.max(at, 0)
        return (
          <button
            type="button"
            // biome-ignore lint/a11y/useSemanticElements: a radio input cannot be the chip and keep its focus ring
            role="radio"
            key={chip.id}
            ref={stop ? props.chosenRef : undefined}
            aria-checked={on}
            tabIndex={stop ? 0 : -1}
            className={props.look?.chip ?? chipClass(on, chip.dim)}
            data-chip={chip.id}
            title={chip.title}
            onClick={(e) => {
              e.currentTarget.focus()
              pick(chip.id)
            }}
          >
            {chip.body ?? chip.label}
          </button>
        )
      })}
      {props.tail}
    </div>
  )
}
