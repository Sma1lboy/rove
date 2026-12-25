import {
  CalendarDay,
  CalendarGrid,
  CalendarHeading,
  CalendarMonthSelect,
  CalendarNext,
  CalendarPrevious,
  CalendarWeekday,
  CalendarWeekdays,
  CalendarWeeks,
  CalendarYearSelect,
  Calendar as Root,
} from "@ui-sdk/react/calendar"
import { cn } from "../cn"
import { Icon } from "../icon"
import { iconButton } from "../recipes"

export type DateRange = readonly [string, string]

const STEP = `${iconButton()} focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-ring data-disabled:cursor-default data-disabled:opacity-35`
const CELL =
  "group/day relative size-8 cursor-pointer p-0 text-center align-middle outline-none select-none data-disabled:cursor-default data-unavailable:cursor-default touch:size-10 data-range-middle:bg-[color-mix(in_oklab,var(--primary)_14%,transparent)] before:absolute before:inset-y-0 before:-z-1 data-range-start:before:right-0 data-range-start:before:left-1/2 data-range-start:before:bg-[color-mix(in_oklab,var(--primary)_14%,transparent)] data-range-end:before:right-1/2 data-range-end:before:left-0 data-range-end:before:bg-[color-mix(in_oklab,var(--primary)_14%,transparent)] data-range-start:data-range-end:before:hidden first:data-range-middle:rounded-l-control last:data-range-middle:rounded-r-control first:data-range-end:before:hidden last:data-range-start:before:hidden"
const DAY =
  "relative mx-auto grid size-8 place-items-center rounded-control font-sans text-meta text-foreground tabular-nums transition-[background-color,color,scale] duration-120 ease-out group-hover/day:bg-accent group-active/day:scale-92 group-focus-visible/day:outline-1 group-focus-visible/day:outline-offset-1 group-focus-visible/day:outline-ring group-data-outside/day:text-subtle-foreground/60 group-data-preview/day:bg-accent group-data-unavailable/day:text-subtle-foreground group-data-unavailable/day:line-through group-data-unavailable/day:group-hover/day:bg-transparent group-data-disabled/day:opacity-35 group-data-disabled/day:group-hover/day:bg-transparent group-data-disabled/day:group-active/day:scale-none motion-reduce:transition-none motion-reduce:group-active/day:scale-none touch:size-10 touch:text-body"
const PICKED =
  "group-data-selected/day:bg-primary group-data-selected/day:font-medium group-data-selected/day:text-primary-foreground group-data-selected/day:group-hover/day:bg-primary"
const MIDDLE =
  "group-data-range-middle/day:group-data-selected/day:rounded-none group-data-range-middle/day:group-data-selected/day:bg-transparent group-data-range-middle/day:group-data-selected/day:font-normal group-data-range-middle/day:group-data-selected/day:text-foreground group-data-range-middle/day:group-data-selected/day:group-hover/day:bg-transparent"
const TODAY =
  "group-data-today/day:font-semibold group-data-today/day:text-[color-mix(in_oklab,var(--primary)_85%,var(--foreground))] group-data-today/day:after:absolute group-data-today/day:after:bottom-1 group-data-today/day:after:size-0.75 group-data-today/day:after:rounded-full group-data-today/day:after:bg-current group-data-today/day:group-data-selected/day:text-primary-foreground"

const JUMP =
  "cursor-pointer appearance-none rounded-control bg-transparent py-1 pr-6 pl-2 font-sans text-body font-semibold text-foreground outline-none transition-colors duration-120 ease-out hover:bg-control focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-ring data-disabled:cursor-default motion-reduce:transition-none"
const JUMP_MARK = "pointer-events-none absolute top-1/2 right-1.5 -translate-y-1/2 text-subtle-foreground"

const OFFSETS = [0, 1, 2] as const

export function Months({ months = 1, jump }: { months?: number; jump?: boolean }) {
  return (
    <div className="flex flex-col gap-2 font-sans">
      <div className={cn("flex items-center gap-1", !jump && "pl-2")}>
        <CalendarHeading
          className={jump ? "sr-only" : "m-0 min-w-0 flex-1 truncate text-body font-semibold text-foreground"}
        />
        {jump && (
          <div className="flex min-w-0 flex-1 items-center">
            <span className="relative flex">
              <CalendarMonthSelect className={JUMP} />
              <Icon name="chevron-down" size="xs" className={JUMP_MARK} />
            </span>
            <span className="relative flex">
              <CalendarYearSelect className={`${JUMP} tabular-nums`} />
              <Icon name="chevron-down" size="xs" className={JUMP_MARK} />
            </span>
          </div>
        )}
        <CalendarPrevious className={STEP}>
          <Icon name="chevron-left" size="sm" />
        </CalendarPrevious>
        <CalendarNext className={STEP}>
          <Icon name="chevron-right" size="sm" />
        </CalendarNext>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-2 w-narrow:flex-col">
        {OFFSETS.slice(0, months).map((offset) => (
          <CalendarGrid
            key={offset}
            offset={offset}
            className="isolate border-separate border-spacing-x-0 border-spacing-y-0.5"
          >
            <CalendarWeekdays>
              {(index) => (
                <CalendarWeekday
                  index={index}
                  className="h-7 w-8 p-0 text-center text-meta font-normal text-subtle-foreground touch:w-10"
                />
              )}
            </CalendarWeekdays>
            <CalendarWeeks>
              {(cell) => (
                <CalendarDay value={cell.date} className={CELL}>
                  {(state) => <span className={cn(DAY, PICKED, TODAY, MIDDLE)}>{state.label.replace(/\P{Nd}/gu, "")}</span>}
                </CalendarDay>
              )}
            </CalendarWeeks>
          </CalendarGrid>
        ))}
      </div>
    </div>
  )
}

type Limits = {
  min?: string
  max?: string
  unavailable?: readonly string[] | ((date: string) => boolean)
  months?: number
  jump?: boolean
  today?: string
  locale?: string
  weekStartsOn?: number
  disabled?: boolean
  className?: string
}

export function Calendar(
  props: Limits &
    (
      | { label: string; value: string | null; onPick: (next: string | null) => void; range?: false; many?: false }
      | {
          label: string
          value: readonly string[]
          onPick: (next: readonly string[]) => void
          many: true
          range?: false
        }
      | {
          label: string
          value: DateRange | null
          onPick: (next: DateRange | null) => void
          range: true
          many?: false
          minDays?: number
          maxDays?: number
        }
    ),
) {
  return (
    <Root
      aria-label={props.label}
      mode={props.range ? "range" : props.many ? "multiple" : "single"}
      value={props.value as string | string[] | null}
      minDays={props.range ? props.minDays : undefined}
      maxDays={props.range ? props.maxDays : undefined}
      onValueChange={(next) => (props.onPick as (next: unknown) => void)(next)}
      min={props.min}
      max={props.max}
      unavailable={props.unavailable as never}
      months={props.months}
      pageBy={props.months && props.months > 1 ? "page" : undefined}
      today={props.today}
      locale={props.locale}
      weekStartsOn={props.weekStartsOn}
      weekdayFormat="two-letter"
      fixedWeeks
      showOutsideDays
      disabled={props.disabled}
      className={cn(
        "inline-flex w-fit max-w-full rounded-overlay bg-panel p-3 data-disabled:opacity-50",
        props.className,
      )}
    >
      <Months months={props.months} jump={props.jump} />
    </Root>
  )
}
