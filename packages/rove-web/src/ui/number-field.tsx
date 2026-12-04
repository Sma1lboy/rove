import { IconChevronDown, IconChevronUp } from "@tabler/icons-react"
import { useEffect, useRef, useState } from "react"

const STEP =
  "grid w-5 flex-1 place-items-center text-subtle hover:bg-hover hover:text-ink disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-subtle touch:w-10"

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
      {dir > 0 ? <IconChevronUp className="size-3" /> : <IconChevronDown className="size-3" />}
    </button>
  )
  return (
    <div className="inline-flex w-24 flex-none items-stretch overflow-hidden rounded-sm border-hairline border-line focus-within:border-line-active touch:w-36">
      <input
        ref={field}
        className="min-w-0 flex-1 border-0 bg-transparent py-1.5 pr-1 pl-2.5 text-right font-sans text-body text-ink tabular-nums outline-none touch:min-h-10"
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
