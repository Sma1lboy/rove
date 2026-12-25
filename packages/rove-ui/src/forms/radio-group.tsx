import { RadioGroup as Group, Radio, RadioIndicator } from "@ui-sdk/react/radio"
import { type ReactNode, useId } from "react"
import { cn } from "../cn"
import { PRESS } from "../motion"
import { CHOICE_HINT, CHOICE_HIT, CHOICE_ROW, CHOICE_TEXT } from "./checkbox"

const DOT = `group/dot ${CHOICE_HIT} mt-px grid size-4 flex-none cursor-pointer place-items-center rounded-control border-hairline border-border-strong bg-panel p-0 transition-[background-color,border-color,scale] duration-120 ease-out not-data-disabled:hover:border-foreground/70 not-data-disabled:data-press:scale-92 data-checked:border-primary data-checked:bg-primary not-data-disabled:data-checked:hover:border-primary data-disabled:cursor-default data-disabled:opacity-50 aria-invalid:border-destructive motion-reduce:transition-none motion-reduce:not-data-disabled:data-press:scale-none touch:size-5`
const PIP =
  "size-1.5 scale-0 rounded-control bg-primary-foreground opacity-0 transition-[scale,opacity] duration-180 ease-snap group-data-checked/dot:scale-100 group-data-checked/dot:opacity-100 motion-reduce:transition-none touch:size-2"
const LABEL = "text-body leading-[1.4] text-foreground select-none"
const PLAIN = `${CHOICE_ROW} cursor-pointer has-data-disabled:cursor-default has-data-disabled:[&_[data-text]]:opacity-60`
const CARD = `${PLAIN} rounded-item border-hairline border-transparent bg-control p-3 transition-[background-color,border-color] duration-120 ease-out has-data-checked:border-[color-mix(in_oklab,var(--primary)_45%,transparent)] hover:not-has-data-disabled:not-has-data-checked:bg-selected has-data-checked:bg-[color-mix(in_oklab,var(--primary)_12%,var(--panel))] has-focus-visible:outline-1 has-focus-visible:outline-offset-1 has-focus-visible:outline-ring motion-reduce:transition-none [&_[data-slot=radio]]:outline-none touch:p-3.5`

export interface RadioPick<T extends string> {
  readonly value: T
  readonly label: ReactNode
  readonly hint?: ReactNode
  readonly trail?: ReactNode
  readonly disabled?: boolean
}

function Pick<T extends string>(props: { pick: RadioPick<T>; cards: boolean; invalid?: boolean }) {
  const id = useId()
  const { pick } = props
  return (
    <label htmlFor={`${id}r`} className={props.cards ? CARD : PLAIN}>
      <Radio
        id={`${id}r`}
        value={pick.value}
        disabled={pick.disabled}
        aria-describedby={pick.hint ? id : undefined}
        aria-invalid={props.invalid || undefined}
        className={DOT}
        {...PRESS}
      >
        <RadioIndicator keepMounted className={PIP} />
      </Radio>
      <span data-text="" className={`${CHOICE_TEXT} flex-1`}>
        <span className={cn(LABEL, pick.hint || props.cards ? "font-medium" : "")}>{pick.label}</span>
        {pick.hint && (
          <span id={id} className={CHOICE_HINT}>
            {pick.hint}
          </span>
        )}
      </span>
      {pick.trail && (
        <span data-text="" className="flex-none text-body leading-[1.4] text-muted-foreground tabular-nums">
          {pick.trail}
        </span>
      )}
    </label>
  )
}

export function RadioGroup<T extends string>(props: {
  label: string
  value: T | null
  picks: readonly RadioPick<T>[]
  onPick: (next: T) => void
  look?: "list" | "cards"
  columns?: boolean
  disabled?: boolean
  invalid?: boolean
  required?: boolean
  name?: string
}) {
  const cards = props.look === "cards"
  return (
    <Group<T>
      aria-label={props.label}
      value={props.value}
      onValueChange={(next) => next !== null && next !== props.value && props.onPick(next)}
      disabled={props.disabled}
      required={props.required}
      name={props.name}
      className={cn(
        "min-w-0",
        props.columns ? "grid grid-cols-2 gap-x-6 w-narrow:grid-cols-1" : "flex flex-col",
        cards ? "gap-2 gap-x-2" : "gap-y-2.5 touch:gap-y-4",
      )}
    >
      {props.picks.map((pick) => (
        <Pick key={pick.value} pick={pick} cards={cards} invalid={props.invalid} />
      ))}
    </Group>
  )
}
