import { IconCheck } from "@tabler/icons-react"
import { type ComponentProps, type ReactNode, useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { haptic } from "./haptic"

const reducedMotion = (): boolean => matchMedia("(prefers-reduced-motion: reduce)").matches

const SCRIM = "fixed inset-x-0 top-0 z-50 flex h-(--vvh,100dvh) items-end bg-[var(--scrim)]"
const PANEL =
  "static m-0 flex max-h-[85dvh] w-full max-w-none flex-col rounded-t-[16px] border-0 p-0 text-inherit bg-card pb-[calc(env(safe-area-inset-bottom)+12px)] shadow-dialog focus:outline-none keyboard:max-h-[calc(var(--vvh,100dvh)-24px)] keyboard:pb-3"
const HEAD = "flex flex-none touch-none flex-col"
const DRAGGING = "transition-none"
const SETTLING = "transition-transform duration-200 ease-snap motion-reduce:transition-none"
const HANDLE = "mx-auto mt-2 mb-1 h-1 w-9 rounded-full bg-border-strong"
const TITLE = "m-0 px-5 pt-2 pb-2 font-sans text-body font-semibold text-foreground"
export const SHEET_LIST = "flex min-h-0 flex-col overflow-y-auto px-3 pb-1"
const ROW =
  "flex min-h-11 w-full flex-none items-center gap-3 rounded-sm px-2 text-left font-sans text-body hover:bg-accent active:bg-accent focus-visible:bg-accent focus-visible:outline-none"
const ROW_TONE = {
  ink: "text-foreground",
  danger: "text-destructive",
  muted: "text-muted-foreground",
  cancel: "justify-center font-semibold text-foreground",
  action: "justify-center font-semibold text-primary",
} as const
const STACK =
  "flex min-h-11 w-full flex-none flex-col justify-center gap-1 rounded-sm px-2 py-2 text-left font-sans text-foreground hover:bg-accent active:bg-accent focus-visible:bg-accent focus-visible:outline-none disabled:opacity-60"
export const SHEET_SEP = "mx-2 my-1 h-px flex-none border-none bg-border"
const CHECK = "ml-auto size-4 flex-none text-primary"
const FLICK_PX_PER_MS = 0.5
const LET_GO = 1 / 3

export function Sheet(props: {
  label: string
  title?: string
  header?: (close: () => void) => ReactNode
  onClose: () => void
  children: (close: () => void) => ReactNode
}) {
  const drag = useRef<{ y: number; at: number } | null>(null)
  const panel = useRef<HTMLDialogElement>(null)
  const [leaving, setLeaving] = useState(false)
  const [pull, setPull] = useState<{ by: number; held: boolean } | null>(null)
  const pressedScrim = useRef(false)
  const close = () => (reducedMotion() ? props.onClose() : setLeaving(true))
  useEffect(() => {
    if (!panel.current?.contains(document.activeElement)) panel.current?.focus()
  }, [])
  return createPortal(
    <div
      className={`${SCRIM} ${leaving ? "pointer-events-none animate-fade-out" : "motion-safe:animate-fade-in"}`}
      onPointerDown={(e) => {
        pressedScrim.current = e.target === e.currentTarget
      }}
      onClick={(e) => pressedScrim.current && e.target === e.currentTarget && close()}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.nativeEvent.isComposing || e.keyCode === 229) return
        e.stopPropagation()
        e.nativeEvent.stopImmediatePropagation()
        close()
      }}
    >
      <dialog
        ref={panel}
        tabIndex={-1}
        open
        aria-modal="true"
        aria-label={props.label}
        className={`${PANEL} ${pull ? (pull.held ? DRAGGING : SETTLING) : leaving ? "animate-sheet-out" : "motion-safe:animate-sheet-in"}`}
        style={pull ? { transform: `translateY(${pull.by}px)` } : undefined}
        onAnimationEnd={(e) => leaving && e.target === e.currentTarget && props.onClose()}
        onTransitionEnd={(e) => {
          if (e.target !== e.currentTarget || !pull || pull.held) return
          if (pull.by > 0) props.onClose()
          else setPull(null)
        }}
        onTouchStart={(e) => {
          const y = e.touches[0]?.clientY
          drag.current = y === undefined || scrolledDown(e.target, e.currentTarget) ? null : { y, at: e.timeStamp }
        }}
        onTouchMove={(e) => {
          const from = drag.current
          const y = e.touches[0]?.clientY
          if (!from || y === undefined) return
          const by = y - from.y
          if (by > 0) setPull({ by, held: true })
          else if (pull) setPull(null)
        }}
        onTouchEnd={(e) => {
          const from = drag.current
          drag.current = null
          if (!from || !pull) return
          const height = e.currentTarget.offsetHeight
          const speed = pull.by / Math.max(e.timeStamp - from.at, 1)
          const gone = pull.by > height * LET_GO || speed > FLICK_PX_PER_MS
          if (gone) haptic()
          if (reducedMotion() || pull.by >= height) return gone ? props.onClose() : setPull(null)
          if (gone) setLeaving(true)
          setPull({ by: gone ? height : 0, held: false })
        }}
        onTouchCancel={() => {
          drag.current = null
          if (pull) setPull({ by: 0, held: false })
        }}
      >
        <div className={HEAD}>
          <span className={HANDLE} aria-hidden="true" />
          {props.header ? props.header(close) : props.title && <h2 className={TITLE}>{props.title}</h2>}
        </div>
        {props.children(close)}
      </dialog>
    </div>,
    document.body,
  )
}

function scrolledDown(from: EventTarget, panel: HTMLElement): boolean {
  for (let el = from instanceof HTMLElement ? from : null; el && el !== panel; el = el.parentElement)
    if (el.scrollTop > 0) return true
  return false
}

export function SheetRow(
  props: Omit<ComponentProps<"button">, "className" | "type"> & { tone?: keyof typeof ROW_TONE; stacked?: boolean },
) {
  const { tone = "ink", stacked = false, ...rest } = props
  return <button type="button" className={stacked ? STACK : `${ROW} ${ROW_TONE[tone]}`} {...rest} />
}

export function SheetCheck() {
  return <IconCheck className={CHECK} aria-hidden="true" />
}

export function PickSheet<T extends string | number>(props: {
  title: string
  value: T
  picks: readonly { readonly value: T; readonly label: string }[]
  onPick: (next: T) => void
  onClose: () => void
}) {
  const current = useRef<HTMLButtonElement>(null)
  useEffect(() => current.current?.focus(), [])
  return (
    <Sheet label={props.title} title={props.title} onClose={props.onClose}>
      {(close) => (
        <div className={SHEET_LIST}>
          {props.picks.map((pick) => {
            const on = pick.value === props.value
            return (
              <SheetRow
                key={pick.value}
                ref={on ? current : undefined}
                aria-pressed={on}
                onClick={() => {
                  haptic()
                  close()
                  if (!on) props.onPick(pick.value)
                }}
              >
                <span className="min-w-0">{pick.label}</span>
                {on && <SheetCheck />}
              </SheetRow>
            )
          })}
        </div>
      )}
    </Sheet>
  )
}
