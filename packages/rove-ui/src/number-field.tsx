import {
  NumberInput,
  NumberInputControl,
  NumberInputDecrement,
  NumberInputGroup,
  NumberInputIncrement,
} from "@ui-sdk/react/number-input"
import { useEffect, useRef, useState } from "react"
import { Icon } from "./icon"
import { EASE_COLORS, FIELD_EDGE, FORM_HEIGHT } from "./recipes"

const STEP =
  "grid size-6 flex-none cursor-pointer place-items-center rounded-control bg-raised text-muted-foreground shadow-knob transition-[color,background-color,opacity,scale] duration-120 ease-out hover:text-foreground not-data-disabled:active:scale-92 data-disabled:cursor-default data-disabled:opacity-45 data-disabled:hover:text-muted-foreground motion-reduce:transition-none motion-reduce:not-data-disabled:active:scale-none touch:size-9 w-narrow:size-9"

const PLAIN = { useGrouping: false } as const
const STEPPED = new Set(["increment-press", "decrement-press", "step-key", "wheel"])
const WHOLE = /^\s*-?\d+\s*$/

export function NumberField(props: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  live?: boolean
  onCommit: (next: number) => void
}) {
  const step = props.step ?? 1
  const [now, setNow] = useState(props.value)
  const shown = useRef(props.value)
  const sent = useRef(props.value)
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => {
    setNow(props.value)
    shown.current = props.value
    sent.current = props.value
  }, [props.value])
  const send = (next: number) => {
    if (next === sent.current) return
    sent.current = next
    props.onCommit(next)
  }
  const keepFocus = (e: { preventDefault: () => void }) => e.preventDefault()
  return (
    <NumberInput
      className="contents"
      value={now}
      min={props.min}
      max={props.max}
      step={1}
      smallStep={1}
      largeStep={step * 10}
      format={PLAIN}
      wheel
      onValueChange={(next, details) => {
        if (next === null || !Number.isInteger(next)) return details.cancel()
        if (details.reason === "input-commit" && !WHOLE.test(field.current?.value ?? "")) return details.cancel()
        const e = details.event as Partial<KeyboardEvent> | undefined
        const plain =
          STEPPED.has(details.reason) && !e?.shiftKey && !e?.altKey && !/^(Page|Home|End)/.test(e?.key ?? "")
        const to = plain
          ? Math.min(props.max, Math.max(props.min, shown.current + Math.sign(next - shown.current) * step))
          : next
        shown.current = to
        setNow(to)
        if (props.live) send(to)
      }}
      onValueCommit={() => send(shown.current)}
    >
      <NumberInputGroup
        className={`inline-flex w-28 flex-none items-stretch rounded-control ${FIELD_EDGE} ${EASE_COLORS} ${FORM_HEIGHT} touch:w-40 w-narrow:w-40`}
      >
        <NumberInputControl
          ref={field}
          className="min-w-0 flex-1 border-0 bg-transparent py-1 pr-1 pl-3 text-left font-sans text-meta text-foreground tabular-nums outline-none"
          role="spinbutton"
          inputMode="numeric"
          aria-label={props.label}
          aria-valuenow={now}
          aria-valuemin={props.min}
          aria-valuemax={props.max}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) e.currentTarget.blur()
          }}
        />
        <div className="flex flex-none items-center gap-1 pr-edge-1">
          <NumberInputDecrement aria-hidden="true" className={STEP} onMouseDown={keepFocus}>
            <Icon name="minus" size="xs" />
          </NumberInputDecrement>
          <NumberInputIncrement aria-hidden="true" className={STEP} onMouseDown={keepFocus}>
            <Icon name="add" size="xs" />
          </NumberInputIncrement>
        </div>
      </NumberInputGroup>
    </NumberInput>
  )
}
