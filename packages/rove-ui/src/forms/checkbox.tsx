import { CheckboxIndicator, Checkbox as Control, CheckboxGroup as Group } from "@ui-sdk/react/checkbox"
import { Field, FieldDescription, FieldLabel } from "@ui-sdk/react/field"
import type { ReactNode } from "react"
import { cn } from "../cn"
import { Mark } from "../glyph"
import { PRESS } from "../motion"

export const CHOICE_ROW = "flex min-w-0 items-start gap-2 font-sans touch:gap-3"
export const CHOICE_TEXT = "flex min-w-0 flex-col gap-0.5"
export const CHOICE_LABEL =
  "cursor-pointer text-body leading-[1.4] text-foreground select-none data-disabled:cursor-default data-disabled:text-subtle-foreground"
export const CHOICE_HINT = "m-0 text-meta leading-[1.4] text-pretty text-subtle-foreground"
export const CHOICE_HIT =
  "relative after:absolute after:-inset-2 after:content-[''] touch:after:-inset-3.5 focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-ring"

const BOX = `group/box ${CHOICE_HIT} mt-px grid size-4 flex-none cursor-pointer place-items-center rounded-[min(var(--radius-xs),var(--radius-item))] border-hairline border-border-strong bg-panel p-0 text-primary-foreground transition-[background-color,border-color,scale] duration-120 ease-out not-data-disabled:hover:border-foreground/70 not-data-disabled:data-press:scale-92 data-checked:border-primary data-checked:bg-primary data-indeterminate:border-primary data-indeterminate:bg-primary not-data-disabled:data-checked:hover:border-primary not-data-disabled:data-indeterminate:hover:border-primary data-disabled:cursor-default data-disabled:opacity-50 aria-invalid:border-destructive! motion-reduce:transition-none motion-reduce:not-data-disabled:data-press:scale-none touch:size-5`
const TICK =
  "col-start-1 row-start-1 grid scale-50 place-items-center text-[11px] opacity-0 transition-[scale,opacity] duration-150 ease-snap motion-reduce:transition-none touch:text-[13px]"

function Tick(props: {
  checked?: boolean | "indeterminate"
  onChange?: (next: boolean) => void
  value?: string
  parent?: boolean
  name?: string
  required?: boolean
  disabled?: boolean
  invalid?: boolean
  label?: string
}) {
  return (
    <Control
      checked={props.checked}
      onCheckedChange={(next) => props.onChange?.(next === true)}
      value={props.value}
      parent={props.parent}
      name={props.name}
      required={props.required}
      disabled={props.disabled}
      aria-invalid={props.invalid || undefined}
      aria-label={props.label}
      className={BOX}
      {...PRESS}
    >
      <CheckboxIndicator keepMounted className="contents" aria-hidden="true">
        <span className={cn(TICK, "group-data-checked/box:scale-100 group-data-checked/box:opacity-100")}>
          <Mark is="check" />
        </span>
        <span className={cn(TICK, "group-data-indeterminate/box:scale-100 group-data-indeterminate/box:opacity-100")}>
          <Mark is="minus" />
        </span>
      </CheckboxIndicator>
    </Control>
  )
}

function Row(props: { label: ReactNode; hint?: ReactNode; disabled?: boolean; children: ReactNode }) {
  return (
    <Field disabled={props.disabled} className={CHOICE_ROW}>
      {props.children}
      <span className={CHOICE_TEXT}>
        <FieldLabel className={cn(CHOICE_LABEL, props.hint ? "font-medium" : "")}>{props.label}</FieldLabel>
        {props.hint && <FieldDescription className={CHOICE_HINT}>{props.hint}</FieldDescription>}
      </span>
    </Field>
  )
}

export function Checkbox(props: {
  checked: boolean | "mixed"
  onChange: (next: boolean) => void
  label: ReactNode
  hint?: ReactNode
  bare?: boolean
  disabled?: boolean
  invalid?: boolean
  required?: boolean
  name?: string
  value?: string
}) {
  const box = (
    <Tick
      checked={props.checked === "mixed" ? "indeterminate" : props.checked}
      onChange={props.onChange}
      name={props.name}
      value={props.value}
      required={props.required}
      disabled={props.disabled}
      invalid={props.invalid}
      label={props.bare && typeof props.label === "string" ? props.label : undefined}
    />
  )
  return props.bare ? (
    box
  ) : (
    <Row label={props.label} hint={props.hint} disabled={props.disabled}>
      {box}
    </Row>
  )
}

export interface CheckPick<T extends string> {
  readonly value: T
  readonly label: ReactNode
  readonly hint?: ReactNode
  readonly disabled?: boolean
}

export function CheckboxGroup<T extends string>(props: {
  label: string
  value: readonly T[]
  picks: readonly CheckPick<T>[]
  onChange: (next: T[]) => void
  all?: ReactNode
  columns?: boolean
  disabled?: boolean
  invalid?: boolean
  required?: boolean
  name?: string
}) {
  return (
    <Group<T>
      aria-label={props.label}
      value={[...props.value]}
      allValues={props.picks.map((pick) => pick.value)}
      onValueChange={(next) => props.onChange(next)}
      disabled={props.disabled}
      required={props.required}
      name={props.name}
      className="flex min-w-0 flex-col gap-2 touch:gap-4"
    >
      {props.all && (
        <Row label={props.all} disabled={props.disabled}>
          <Tick parent disabled={props.disabled} />
        </Row>
      )}
      <div
        className={cn(
          "min-w-0 gap-x-6 gap-y-2 touch:gap-y-4",
          props.columns ? "grid grid-cols-2 w-narrow:grid-cols-1" : "flex flex-col",
          props.all ? "pl-6.5 touch:pl-8" : "",
        )}
      >
        {props.picks.map((pick) => (
          <Row key={pick.value} label={pick.label} hint={pick.hint} disabled={props.disabled || pick.disabled}>
            <Tick value={pick.value} disabled={pick.disabled} invalid={props.invalid} />
          </Row>
        ))}
      </div>
    </Group>
  )
}
