import { bindLayer } from "@ui-sdk/core"
import { type ComponentProps, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { haptic } from "./haptic"
import { Icon } from "./icon"
import { reducedMotion, rowsIn, turnRound } from "./motion"
import { usePullDown } from "./pull-down"

const SCRIM = "fixed inset-x-0 top-(--vvt,0px) z-50 flex h-(--vvh,100dvh) items-end bg-[var(--scrim)]"
const PANEL =
  "static m-0 flex w-full max-w-none flex-col rounded-t-lg border-0 p-0 text-inherit bg-card pb-[calc(env(safe-area-inset-bottom)+12px)] shadow-dialog focus:outline-none keyboard:max-h-[calc(var(--vvh,100dvh)-24px)] keyboard:pb-3"
const TALL = "max-h-[calc(100dvh-env(safe-area-inset-top)-24px)]"
const HEAD = "flex flex-none touch-none flex-col"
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

export function Sheet(props: {
  label: string
  title?: string
  header?: (close: () => void) => ReactNode
  restoreFocus?: { readonly current: boolean }
  keepFocus?: boolean
  tall?: boolean
  onClose: () => void
  children: (close: () => void) => ReactNode
}) {
  const panel = useRef<HTMLDialogElement>(null)
  const [leaving, setLeaving] = useState(false)
  const pull = usePullDown(props.onClose, () => setLeaving(true))
  const scrim = useRef<HTMLDivElement>(null)
  const onClose = useRef(props.onClose)
  onClose.current = props.onClose
  const restoreFocus = useRef(props.restoreFocus)
  restoreFocus.current = props.restoreFocus
  const keepFocus = useRef(props.keepFocus)
  const close = () => {
    if (reducedMotion()) return onClose.current()
    turnRound(panel.current)
    turnRound(scrim.current)
    setLeaving(true)
  }
  const latestClose = useRef(close)
  latestClose.current = close
  useEffect(() => {
    const before = document.activeElement
    if (!keepFocus.current && !panel.current?.contains(before)) panel.current?.focus()
    return () => {
      const now = document.activeElement
      if (now && now !== document.body && !panel.current?.contains(now)) return
      if (restoreFocus.current?.current !== false && before instanceof HTMLElement && before.isConnected) before.focus()
    }
  }, [])
  useEffect(() => {
    const el = panel.current
    if (!el || leaving) return
    return bindLayer(el, {
      modal: true,
      contains: (node) => !scrim.current?.contains(node),
      onDismiss: (reason, e) => {
        if (reason === "escape-key") e.stopImmediatePropagation()
        latestClose.current()
      },
    })
  }, [leaving])
  return createPortal(
    <div
      ref={scrim}
      className={`${SCRIM} ${leaving ? "pointer-events-none animate-fade-out" : "motion-safe:animate-fade-in"}`}
      onMouseDown={(e) => props.keepFocus && e.preventDefault()}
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
        data-yields-focus={leaving || props.keepFocus ? "" : undefined}
        aria-label={props.label}
        className={`${PANEL} ${props.tall ? TALL : "max-h-[85dvh]"} ${pull.pulling ? pull.className : leaving ? "animate-sheet-out" : pull.moved ? "" : "motion-safe:animate-sheet-in"}`}
        style={pull.style}
        onAnimationEnd={(e) => leaving && e.target === e.currentTarget && props.onClose()}
        {...pull.bind}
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

export function SheetRow(
  props: Omit<ComponentProps<"button">, "className" | "type"> & { tone?: keyof typeof ROW_TONE; stacked?: boolean },
) {
  const { tone = "ink", stacked = false, ...rest } = props
  return <button type="button" className={stacked ? STACK : `${ROW} ${ROW_TONE[tone]}`} {...rest} />
}

export function SheetCheck() {
  return <Icon name="check" size="md" className="ml-auto text-primary" />
}

export function PickSheet<T extends string | number>(props: {
  title: string
  value: T
  picks: readonly { readonly value: T; readonly label: string }[]
  onPick: (next: T) => void
  onClose: () => void
}) {
  const current = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => current.current?.focus(), [])
  useLayoutEffect(() => rowsIn(list.current), [])
  return (
    <Sheet label={props.title} title={props.title} onClose={props.onClose}>
      {(close) => (
        <div ref={list} className={SHEET_LIST}>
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
