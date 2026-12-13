import { useEffect, useRef, useState } from "react"
import { composing } from "../ime.ts"
import { Chevron } from "./chevron.tsx"
import { FIELD_EDGE } from "./text.ts"
import { FORM_HEIGHT } from "./toolbar.ts"

const STEP =
  "grid flex-1 place-items-center pr-2.5 pl-1.5 text-subtle-foreground hover:bg-accent hover:text-foreground disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-subtle-foreground touch:w-10 touch:px-0"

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
  const [draft, setDraft] = useState(String(props.value))
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => setDraft(String(props.value)), [props.value])
  const typed = draft.trim() !== "" && Number.isInteger(Number(draft)) ? Number(draft) : null
  const now = typed ?? props.value
  const commit = (to: number) => {
    const next = Math.min(props.max, Math.max(props.min, to))
    setDraft(String(next))
    if (next !== props.value) props.onCommit(next)
  }
  const nudge = useRef((_dir: number) => {})
  nudge.current = (dir) => commit(now + dir * step)
  useEffect(() => {
    const el = field.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (document.activeElement !== el || e.deltaY === 0) return
      e.preventDefault()
      nudge.current(e.deltaY < 0 ? 1 : -1)
    }
    el.addEventListener("wheel", onWheel, { passive: false })
    return () => el.removeEventListener("wheel", onWheel)
  }, [])
  const arrow = (dir: 1 | -1) => (
    <button
      type="button"
      tabIndex={-1}
      aria-hidden="true"
      className={STEP}
      disabled={dir > 0 ? now >= props.max : now <= props.min}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => nudge.current(dir)}
    >
      <Chevron className={dir > 0 ? "rotate-180" : ""} />
    </button>
  )
  return (
    <div
      className={`inline-flex w-24 flex-none items-stretch overflow-hidden rounded-sm ${FIELD_EDGE} ${FORM_HEIGHT} touch:w-36`}
    >
      <input
        ref={field}
        className="min-w-0 flex-1 border-0 bg-transparent py-1.5 pr-1 pl-2.5 text-right font-sans text-meta text-foreground tabular-nums outline-none"
        role="spinbutton"
        inputMode="numeric"
        autoComplete="off"
        aria-label={props.label}
        aria-valuenow={now}
        aria-valuemin={props.min}
        aria-valuemax={props.max}
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value)
          const next = Number(e.target.value)
          const whole = e.target.value.trim() !== "" && Number.isInteger(next)
          if (props.live && whole && next >= props.min && next <= props.max && next !== props.value)
            props.onCommit(next)
        }}
        onBlur={() => commit(now)}
        onKeyDown={(e) => {
          if (composing(e)) return
          if (e.key === "Enter") e.currentTarget.blur()
          else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault()
            nudge.current(e.key === "ArrowUp" ? 1 : -1)
          }
        }}
      />
      <div className="flex flex-col touch:flex-row-reverse">
        {arrow(1)}
        {arrow(-1)}
      </div>
    </div>
  )
}
