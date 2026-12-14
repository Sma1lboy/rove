import {
  NumberInput,
  NumberInputControl,
  NumberInputDecrement,
  NumberInputGroup,
  NumberInputIncrement,
} from "@ui-sdk/react/number-input"
import { useEffect, useRef, useState } from "react"
import { Chevron } from "./chevron"
import { FIELD_EDGE, FORM_HEIGHT } from "./recipes"

const STEP =
  "grid flex-1 place-items-center pr-2.5 pl-1.5 text-subtle-foreground hover:bg-accent hover:text-foreground data-disabled:opacity-40 data-disabled:hover:bg-transparent data-disabled:hover:text-subtle-foreground touch:w-10 touch:px-0"

const PLAIN = { useGrouping: false } as const

export function NumberField(props: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  live?: boolean
  onCommit: (next: number) => void
}) {
  const [now, setNow] = useState(props.value)
  const sent = useRef(props.value)
  useEffect(() => {
    setNow(props.value)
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
      step={props.step ?? 1}
      format={PLAIN}
      wheel
      onValueChange={(next, details) => {
        if (next === null) return details.cancel()
        setNow(next)
        if (props.live) send(next)
      }}
      onValueCommit={(next) => next !== null && send(next)}
    >
      <NumberInputGroup
        className={`inline-flex w-24 flex-none items-stretch overflow-hidden rounded-sm ${FIELD_EDGE} ${FORM_HEIGHT} touch:w-36`}
      >
        <NumberInputControl
          className="min-w-0 flex-1 border-0 bg-transparent py-1.5 pr-1 pl-2.5 text-right font-sans text-meta text-foreground tabular-nums outline-none"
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
        <div className="flex flex-col touch:flex-row-reverse">
          <NumberInputIncrement aria-hidden="true" className={STEP} onMouseDown={keepFocus}>
            <Chevron className="rotate-180" />
          </NumberInputIncrement>
          <NumberInputDecrement aria-hidden="true" className={STEP} onMouseDown={keepFocus}>
            <Chevron />
          </NumberInputDecrement>
        </div>
      </NumberInputGroup>
    </NumberInput>
  )
}
