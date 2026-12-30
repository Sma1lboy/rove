import { bindLayer } from "@ui-sdk/core"
import { type ComponentProps, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { layerClosing, layerInstantBack, useOverlayLayer } from "./dialog-parts/layer"
import { haptic } from "./haptic"
import { Icon } from "./icon"
import { reducedMotion, rowsIn, turnRound } from "./motion"
import { usePullDown } from "./pull-down"

const SCRIM = "fixed inset-x-0 top-(--vvt,0px) z-50 flex h-(--vvh,100dvh) items-end bg-[var(--scrim)]"
const PANEL =
  "static m-0 flex w-full max-w-none flex-col rounded-t-overlay border-0 p-0 text-inherit bg-card pb-[calc(env(safe-area-inset-bottom)+12px)] shadow-dialog focus:outline-none keyboard:max-h-[calc(var(--vvh,100dvh)-24px)] keyboard:pb-3"
const TALL = "max-h-[calc(100dvh-env(safe-area-inset-top)-24px)]"
const HEAD = "flex flex-none touch-none flex-col"
const HANDLE = "mx-auto my-2 h-1 w-9 rounded-full bg-border-strong/50"
const TITLE = "m-0 px-5 pt-1 pb-2 font-sans text-title font-semibold text-foreground"
export const SHEET_LIST = "flex min-h-0 flex-col overflow-y-auto scrollbar-quiet px-3 pb-1"
const ROW =
  "flex min-h-11 w-full flex-none items-center gap-3 rounded-item px-2 text-left font-sans text-body font-medium transition-[background-color,scale] duration-120 ease-out motion-reduce:transition-none focus-visible:outline-none disabled:opacity-50"
const ROW_WASH =
  "hover:bg-accent active:bg-accent focus-visible:bg-accent aria-checked:bg-selected aria-pressed:bg-selected"
const ROW_PILL =
  "mt-2 justify-center rounded-control! active:scale-97 motion-reduce:active:scale-none focus-visible:outline-1! focus-visible:outline-offset-1 focus-visible:outline-ring"
const ROW_TONE = {
  ink: `${ROW_WASH} text-foreground`,
  danger:
    "text-[color-mix(in_oklab,var(--destructive)_85%,var(--foreground))] hover:bg-destructive/10 active:bg-destructive/10 focus-visible:bg-destructive/10",
  muted: `${ROW_WASH} text-subtle-foreground`,
  cancel: `${ROW_PILL} bg-control text-foreground hover:bg-selected`,
  action: `${ROW_PILL} bg-primary text-primary-foreground hover:bg-[color-mix(in_oklab,var(--primary)_88%,var(--foreground))]`,
} as const
const STACK =
  "flex min-h-11 w-full flex-none flex-col justify-center gap-0.5 rounded-item px-2 py-2 text-left font-sans text-body text-foreground transition-[background-color] duration-120 ease-out motion-reduce:transition-none focus-visible:outline-none disabled:opacity-50 [&>:first-child]:font-medium"
export const SHEET_SEP = "mx-2 my-1 h-(--hairline) flex-none border-none bg-border has-[+[data-sheet-pill]]:hidden"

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
  useOverlayLayer(scrim)
  const onClose = useRef(props.onClose)
  onClose.current = props.onClose
  const restoreFocus = useRef(props.restoreFocus)
  restoreFocus.current = props.restoreFocus
  const keepFocus = useRef(props.keepFocus)
  const close = () => {
    layerClosing()
    if (reducedMotion() || layerInstantBack()) return onClose.current()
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
  return (
    <button
      type="button"
      data-sheet-pill={tone === "cancel" || tone === "action" ? "" : undefined}
      className={stacked ? `${STACK} ${ROW_WASH}` : `${ROW} ${ROW_TONE[tone]}`}
      {...rest}
    />
  )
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
