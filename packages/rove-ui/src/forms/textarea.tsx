import { Textarea } from "@ui-sdk/react/textarea"
import type { CSSProperties, ReactNode, Ref } from "react"
import { cn } from "../cn"
import { GROW, useGrow } from "../grow"
import { EASE_COLORS, FIELD_EDGE } from "../recipes"

const FRAME = `flex w-full min-w-0 flex-col rounded-overlay ${FIELD_EDGE} ${EASE_COLORS} has-disabled:opacity-50 has-disabled:hover:bg-control`
const AREA = `${GROW} block w-full min-w-0 resize-none border-0 bg-transparent px-3.5 py-0 font-sans text-body leading-[1.45] text-foreground outline-none placeholder:text-subtle-foreground disabled:cursor-default`
const FOOT = "flex min-h-7 items-center gap-2 pr-3.5 pb-2 pl-3.5 font-sans text-meta text-subtle-foreground"

export function TextArea(props: {
  label: string
  value: string
  onChange: (next: string) => void
  placeholder?: string
  rows?: number
  maxRows?: number
  max?: number
  invalid?: boolean
  disabled?: boolean
  readOnly?: boolean
  required?: boolean
  name?: string
  foot?: ReactNode
  onSubmit?: (value: string) => void
  areaRef?: Ref<HTMLTextAreaElement>
}) {
  const grow = useGrow(props.value, props.areaRef)
  const rows = props.rows ?? 3
  const over = props.max !== undefined && props.value.length > props.max
  const near = props.max !== undefined && props.value.length >= props.max * 0.9
  return (
    <div
      data-field-frame=""
      className={cn(FRAME, "pt-2.5 pb-2.5 has-data-foot:pb-0", (props.invalid || over) && "border-destructive!")}
      style={{ "--field-max": `calc(${props.maxRows ?? 10} * 1.45em)` } as CSSProperties}
    >
      <Textarea
        ref={grow}
        rows={rows}
        className={AREA}
        value={props.value}
        onValueChange={(next) => props.onChange(next)}
        placeholder={props.placeholder}
        aria-label={props.label}
        aria-invalid={props.invalid || over || undefined}
        disabled={props.disabled}
        readOnly={props.readOnly}
        required={props.required}
        name={props.name}
        onSubmit={props.onSubmit}
        submitShortcut={props.onSubmit ? "mod+enter" : undefined}
      />
      {(props.foot || props.max !== undefined) && (
        <div data-foot="" className={FOOT}>
          {props.foot}
          {props.max !== undefined && (
            <span
              aria-live={over ? "polite" : "off"}
              className={cn(
                "ml-auto flex-none tabular-nums transition-colors duration-120 ease-out motion-reduce:transition-none",
                over
                  ? "font-medium text-[color-mix(in_oklab,var(--destructive)_85%,var(--foreground))]"
                  : near
                    ? "text-foreground"
                    : "",
              )}
            >
              {props.value.length} / {props.max}
            </span>
          )}
        </div>
      )}
    </div>
  )
}
