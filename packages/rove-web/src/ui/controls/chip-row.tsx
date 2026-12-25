import { type KeyboardEvent, type ReactNode, type Ref, useRef } from "react"
import { CHIPS_ROW, chipClass } from "./form.ts"

export interface Chip<T extends string = string> {
  readonly id: T
  readonly label: string
  readonly title?: string
  readonly dim?: boolean
  readonly mark?: ReactNode
  readonly note?: string
  readonly warn?: boolean
  readonly disabled?: boolean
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
  values?: readonly T[]
  flow?: keyof typeof STEP
  stacked?: boolean
  chosenRef?: Ref<HTMLButtonElement>
  onChange: (id: T) => void
  onEnter?: () => void
}) {
  const root = useRef<HTMLDivElement>(null)
  const current = useRef(props.value)
  current.current = props.value
  const { values } = props
  const at = props.choices.findIndex((c) => c.id === props.value)
  const pick = (id: T) => (values || id !== current.current) && props.onChange(id)
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || props.choices.length === 0) return
    const step = values ? undefined : STEP[props.flow ?? "row"][e.key]
    if (step) {
      const open = props.choices.filter((c) => !c.disabled)
      const from = open.findIndex((c) => c.id === current.current)
      const next = open[(Math.max(from, step < 0 ? 0 : -1) + step + open.length) % open.length]
      if (next) {
        pick(next.id)
        current.current = next.id
        requestAnimationFrame(() => root.current?.querySelector<HTMLElement>("[aria-checked=true]")?.focus())
      }
    } else if (e.key === "Enter" && props.onEnter && !values) props.onEnter()
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  return (
    <div
      ref={root}
      role={values ? "group" : "radiogroup"}
      className={`${CHIPS_ROW} ${props.stacked ? "flex-col items-start" : ""}`}
      aria-label={props.label}
      data-field={props.field}
      onKeyDown={onKeyDown}
    >
      {props.choices.map((chip, i) => {
        const on = values ? values.includes(chip.id) : i === at
        const stop = i === Math.max(at, 0)
        return (
          <button
            type="button"
            // biome-ignore lint/a11y/useSemanticElements: a radio input cannot be the chip and keep its focus ring
            role={values ? "checkbox" : "radio"}
            key={chip.id}
            ref={stop ? props.chosenRef : undefined}
            aria-checked={on}
            tabIndex={stop || values ? 0 : -1}
            disabled={chip.disabled}
            className={chipClass(on, chip.dim)}
            title={chip.title}
            onClick={(e) => {
              e.currentTarget.focus()
              pick(chip.id)
            }}
          >
            {chip.mark}
            <span className="min-w-0 truncate">{chip.label}</span>
            {chip.note && (
              <span className={`flex-none ${chip.warn ? "text-warning" : "text-subtle-foreground"}`}>{chip.note}</span>
            )}
          </button>
        )
      })}
    </div>
  )
}
