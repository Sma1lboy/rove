import {
  Slider as Root,
  SliderControl,
  SliderIndicator,
  SliderThumb,
  SliderTrack,
  SliderValue,
} from "@ui-sdk/react/slider"
import type { CSSProperties } from "react"
import { cn } from "../cn"

const CONTROL =
  "group/slide relative flex h-5 w-full cursor-pointer touch-none items-center rounded-control bg-control transition-[background-color] duration-120 ease-out hover:bg-selected data-disabled:cursor-default data-disabled:hover:bg-control motion-reduce:transition-none touch:h-7"
const TRACK = "relative mx-0.5 h-4 flex-1 [--knob:1rem] touch:h-6 touch:[--knob:1.5rem]"
const FILL =
  "-my-0.5 box-content h-5! rounded-control bg-primary pr-[calc(var(--knob)/2+2px)] transition-[left,width,inset-inline-start] duration-150 ease-snap group-data-dragging/slide:transition-none motion-reduce:transition-none touch:h-7!"
const LEAD = "before:absolute before:inset-y-0 before:-left-0.5 before:w-3 before:rounded-l-control before:bg-primary"
const WRAP = "-ml-[calc(var(--knob)/2+2px)] pl-[calc(var(--knob)/2+2px)]"
const THUMB =
  "size-4 cursor-grab rounded-control bg-[white] shadow-knob transition-[left,inset-inline-start,scale] duration-150 ease-snap has-focus-visible:outline-1 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring data-dragging:cursor-grabbing data-dragging:transition-[scale] motion-safe:data-dragging:scale-115 data-disabled:cursor-default motion-reduce:transition-none touch:size-6"
const TICK = "pointer-events-none absolute top-1/2 size-0.75 -translate-1/2 rounded-control bg-foreground/30"

export interface SliderTick {
  readonly value: number
  readonly label?: string
}

export function Slider<V extends number | readonly [number, number]>(props: {
  label: string
  value: V
  onChange: (next: V) => void
  onCommit?: (next: V) => void
  min?: number
  max?: number
  step?: number
  format?: Intl.NumberFormatOptions | ((value: number) => string)
  ticks?: readonly SliderTick[]
  thumbLabels?: readonly [string, string]
  bare?: boolean
  disabled?: boolean
  name?: string
}) {
  const min = props.min ?? 0
  const max = props.max ?? 100
  const range = typeof props.value !== "number"
  const at = (value: number) => `${((value - min) / (max - min)) * 100}%`
  const named = props.ticks?.some((tick) => tick.label)
  return (
    <Root
      value={(range ? [...(props.value as readonly number[])] : props.value) as number | number[]}
      onValueChange={(next) => props.onChange(next as unknown as V)}
      onValueCommit={(next) => props.onCommit?.(next as unknown as V)}
      min={min}
      max={max}
      step={props.step}
      format={props.format}
      thumbAlignment="edge"
      disabled={props.disabled}
      name={props.name}
      aria-label={props.label}
      className="flex w-full min-w-0 flex-col gap-2 font-sans data-disabled:opacity-50"
    >
      {!props.bare && (
        <div className="flex items-baseline justify-between gap-3 text-meta">
          <span className="min-w-0 truncate font-medium text-foreground" data-tip={props.label} data-tip-cut="">
            {props.label}
          </span>
          <SliderValue className="flex-none text-muted-foreground tabular-nums" />
        </div>
      )}
      <SliderControl className={CONTROL}>
        <SliderTrack className={TRACK}>
          <SliderIndicator className={cn(FILL, range ? WRAP : LEAD)} />
          {props.ticks?.map((tick) => (
            <span
              key={tick.value}
              className={TICK}
              style={{ left: `calc(var(--knob) / 2 + (100% - var(--knob)) * ${(tick.value - min) / (max - min)})` }}
            />
          ))}
          {range ? (
            <>
              <SliderThumb index={0} aria-label={props.thumbLabels?.[0] ?? `${props.label}, from`} className={THUMB} />
              <SliderThumb index={1} aria-label={props.thumbLabels?.[1] ?? `${props.label}, to`} className={THUMB} />
            </>
          ) : (
            <SliderThumb aria-label={props.label} className={THUMB} />
          )}
        </SliderTrack>
      </SliderControl>
      {named && (
        <div
          className="relative mx-2.5 h-4 text-meta text-subtle-foreground tabular-nums touch:mx-3.5"
          aria-hidden="true"
        >
          {props.ticks?.map(
            (tick) =>
              tick.label && (
                <span
                  key={tick.value}
                  className="absolute top-0 -translate-x-1/2 whitespace-nowrap"
                  style={{ left: at(tick.value) } as CSSProperties}
                >
                  {tick.label}
                </span>
              ),
          )}
        </div>
      )}
    </Root>
  )
}
