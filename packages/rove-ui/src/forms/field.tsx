import {
  FieldDescription,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet as Group,
  Field as Root,
} from "@ui-sdk/react/field"
import { type ReactNode, useRef } from "react"
import { cn } from "../cn"
import { Fold } from "../motion"

export const LABEL =
  "font-sans text-meta leading-[1.4] font-medium text-foreground select-none data-disabled:text-subtle-foreground"
export const HINT = "m-0 font-sans text-meta leading-[1.4] text-pretty wrap-anywhere text-subtle-foreground"
const ERROR =
  "m-0 font-sans text-meta leading-[1.4] text-pretty wrap-anywhere text-[color-mix(in_oklab,var(--destructive)_85%,var(--foreground))] select-text"
const NOTE = "font-normal text-subtle-foreground"
const STAR = "text-[color-mix(in_oklab,var(--destructive)_85%,var(--foreground))]"
const FILL = "[&_[data-field-frame]]:w-full"

export function Label(props: {
  children: ReactNode
  required?: boolean
  note?: ReactNode
  htmlFor?: string
  className?: string
}) {
  return (
    <FieldLabel htmlFor={props.htmlFor} className={cn(LABEL, "inline-flex items-baseline gap-1.5", props.className)}>
      <span className="min-w-0">
        {props.children}
        {props.required && (
          <span aria-hidden="true" className={`${STAR} pl-0.5`}>
            *
          </span>
        )}
      </span>
      {props.note && <span className={NOTE}>{props.note}</span>}
    </FieldLabel>
  )
}

function Problem({ error }: { error?: ReactNode }) {
  const last = useRef(error)
  if (error) last.current = error
  return (
    <Fold open={Boolean(error)}>
      <FieldError match className={`${ERROR} pt-1.5`}>
        {error || last.current}
      </FieldError>
    </Fold>
  )
}

export function Field(props: {
  label: ReactNode
  hint?: ReactNode
  error?: ReactNode
  required?: boolean
  note?: ReactNode
  side?: ReactNode
  row?: boolean
  inset?: boolean
  disabled?: boolean
  name?: string
  className?: string
  children: ReactNode
}) {
  const pad = props.inset ? "px-3.5" : ""
  const head = (
    <span className={cn("flex min-w-0 items-baseline justify-between gap-3", pad)}>
      <Label required={props.required} note={props.note}>
        {props.label}
      </Label>
      {props.side && <span className="flex-none font-sans text-meta text-subtle-foreground">{props.side}</span>}
    </span>
  )
  const hint = props.hint && <FieldDescription className={cn(HINT, pad)}>{props.hint}</FieldDescription>
  if (props.row)
    return (
      <Root
        name={props.name}
        disabled={props.disabled}
        invalid={Boolean(props.error)}
        className={cn(
          "grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-1.5 w-narrow:grid-cols-1",
          props.className,
        )}
      >
        <span className="flex min-w-0 flex-col gap-0.5">
          {head}
          {hint}
        </span>
        <span className="flex min-w-0 items-center justify-self-end w-narrow:justify-self-stretch">
          {props.children}
        </span>
        <span className="col-span-full -mt-1.5 min-w-0">
          <Problem error={props.error} />
        </span>
      </Root>
    )
  return (
    <Root
      name={props.name}
      disabled={props.disabled}
      invalid={Boolean(props.error)}
      className={cn("flex min-w-0 flex-col", FILL, props.className)}
    >
      {head}
      <span className="flex min-w-0 flex-col pt-1.5">{props.children}</span>
      {hint && <span className="pt-1.5">{hint}</span>}
      <span className={pad}>
        <Problem error={props.error} />
      </span>
    </Root>
  )
}

export function Fieldset(props: {
  legend: ReactNode
  hint?: ReactNode
  disabled?: boolean
  className?: string
  children: ReactNode
}) {
  return (
    <Group disabled={props.disabled} className={cn("m-0 min-w-0 border-0 p-0", props.className)}>
      <FieldLegend
        className={cn(
          "float-none w-full p-0 font-sans text-title leading-[1.4] font-semibold text-foreground",
          props.hint ? "mb-0.5" : "mb-4",
        )}
      >
        {props.legend}
      </FieldLegend>
      {props.hint && <FieldDescription className={`${HINT} mb-4`}>{props.hint}</FieldDescription>}
      <div className="flex min-w-0 flex-col gap-4">{props.children}</div>
    </Group>
  )
}
