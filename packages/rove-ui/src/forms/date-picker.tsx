import {
  DatePickerClear,
  DatePickerContent,
  DatePickerInput,
  DatePickerPreset,
  DatePickerTrigger,
  DatePicker as Root,
} from "@ui-sdk/react/date-picker"
import { cn } from "../cn"
import { Icon } from "../icon"
import { EASE_COLORS, FIELD_EDGE, FORM_HEIGHT } from "../recipes"
import { type DateRange, Months } from "./calendar"
import { POPUP } from "./popup"

const SIDE =
  "grid flex-none cursor-pointer place-items-center rounded-control text-subtle-foreground transition-colors duration-120 ease-out hover:text-foreground data-disabled:cursor-default motion-reduce:transition-none"
const INPUT =
  "min-w-0 flex-1 border-0 bg-transparent py-1 font-sans text-meta text-foreground tabular-nums outline-none placeholder:text-subtle-foreground data-invalid:text-[color-mix(in_oklab,var(--destructive)_85%,var(--foreground))]"
const PRESET =
  "cursor-pointer rounded-control bg-control px-3 py-1 font-sans text-meta font-medium whitespace-nowrap text-foreground transition-[color,background-color,scale] duration-120 ease-out hover:bg-selected active:scale-97 focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-ring data-selected:bg-[color-mix(in_oklab,var(--primary)_14%,var(--popover))] data-selected:text-[color-mix(in_oklab,var(--primary)_85%,var(--foreground))] motion-reduce:transition-none motion-reduce:active:scale-none touch:min-h-9"

export interface DatePreset<V> {
  readonly label: string
  readonly value: V
}

type Shared = {
  label: string
  placeholder?: string
  clearLabel?: string
  min?: string
  max?: string
  unavailable?: readonly string[] | ((date: string) => boolean)
  jump?: boolean
  today?: string
  locale?: string
  weekStartsOn?: number
  invalid?: boolean
  disabled?: boolean
  required?: boolean
  name?: string
  className?: string
}
type One = {
  range?: false
  value: string | null
  onPick: (next: string | null) => void
  presets?: readonly DatePreset<string>[]
}
type Span = {
  range: true
  value: DateRange | null
  onPick: (next: DateRange | null) => void
  endPlaceholder?: string
  months?: number
  presets?: readonly DatePreset<DateRange>[]
}

export function DatePicker(props: Shared & (One | Span)) {
  const months = props.range ? (props.months ?? 1) : 1
  return (
    <Root
      mode={props.range ? "range" : "single"}
      value={props.value as string | [string, string] | null}
      onValueChange={(next) => (props.onPick as (next: unknown) => void)(next)}
      min={props.min}
      max={props.max}
      unavailable={props.unavailable as never}
      months={months}
      pageBy={months > 1 ? "page" : undefined}
      today={props.today}
      locale={props.locale}
      weekStartsOn={props.weekStartsOn}
      weekdayFormat="two-letter"
      fixedWeeks
      showOutsideDays
      disabled={props.disabled}
      required={props.required}
      name={props.name}
      data-field-frame=""
      className={cn(
        "flex min-w-0 items-stretch rounded-control data-disabled:opacity-50 data-disabled:hover:bg-control",
        FIELD_EDGE,
        EASE_COLORS,
        FORM_HEIGHT,
        "data-invalid:border-destructive!",
        props.invalid && "border-destructive!",
        props.className ?? (props.range ? "w-64 w-narrow:w-full" : "w-44 w-narrow:w-full"),
      )}
    >
      <DatePickerInput
        aria-label={props.range ? `${props.label}, from` : props.label}
        aria-invalid={props.invalid || undefined}
        placeholder={props.placeholder ?? (props.range ? "Start" : "Pick a date")}
        size={props.range ? 10 : undefined}
        className={cn(INPUT, "pl-3", props.range && "grow-0 basis-auto field-sizing-content")}
      />
      {props.range && (
        <>
          <span aria-hidden="true" className="grid flex-none place-items-center px-2 text-meta text-subtle-foreground">
            –
          </span>
          <DatePickerInput
            end
            aria-label={`${props.label}, to`}
            aria-invalid={props.invalid || undefined}
            placeholder={props.endPlaceholder ?? "End"}
            className={INPUT}
          />
        </>
      )}
      <DatePickerClear aria-label={props.clearLabel ?? "Clear"} className={`${SIDE} w-6 data-empty:hidden touch:w-9`}>
        <Icon name="close" size="xs" />
      </DatePickerClear>
      <DatePickerTrigger data-opens="" className={`${SIDE} pr-3 pl-2 data-open:text-foreground touch:pl-3`}>
        <Icon name="calendar" size="sm" />
      </DatePickerTrigger>
      <DatePickerContent
        sideOffset={6}
        align="start"
        className={cn(POPUP, "max-h-(--available-height) max-w-[calc(100vw-16px)] gap-3 overflow-y-auto! p-3")}
      >
        <Months months={months} jump={props.jump} />
        {props.presets && props.presets.length > 0 && (
          <div className="flex max-w-56 flex-wrap gap-1 border-t-hairline border-t-border pt-3">
            {props.presets.map((preset) => (
              <DatePickerPreset key={preset.label} value={preset.value as string | [string, string]} className={PRESET}>
                {preset.label}
              </DatePickerPreset>
            ))}
          </div>
        )}
      </DatePickerContent>
    </Root>
  )
}
