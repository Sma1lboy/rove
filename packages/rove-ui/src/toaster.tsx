import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react"
import { flushSync } from "react-dom"
import { Toaster as Sonner, toast as sonner } from "sonner"
import { Icon } from "./icon"
import { usePhoneWide } from "./phone-wide"

export type ToastTone = "info" | "success" | "warning" | "error" | "question"

export interface ToastItem {
  readonly id: number | string
  readonly text: string
  readonly tone: ToastTone
  readonly about?: { readonly name: string; readonly state: string; readonly ask?: string }
  readonly action?: { readonly label: string; readonly run: () => void }
}

const TOASTER_STYLE = { "--width": "380px" } as CSSProperties

const PILL_SURFACE =
  "inline-flex w-fit max-w-full items-center border-hairline border-border bg-popover font-sans text-meta leading-5 font-medium text-foreground shadow-popover"
const PILL_LINE = "rounded-[max(var(--radius-overlay),var(--radius-control))] py-edge-2 pr-edge-2 pl-edge-4"
const PILL_BLOCK = "rounded-overlay py-edge-3 pr-edge-3 pl-edge-4"
const PILL_BASE = `group relative ${PILL_SURFACE} gap-2 transition-opacity duration-120 motion-reduce:transition-none`
const PILL_BUTTON =
  "relative max-w-[45%] flex-none cursor-pointer transition-[color,background-color,scale] duration-120 ease-out motion-reduce:transition-none motion-reduce:active:scale-none focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-ring"
const PILL_ACTION_LOOK =
  "flex-none whitespace-nowrap rounded-control bg-control px-3 py-1 font-sans text-meta leading-4 font-medium text-foreground"
const PILL_ACTION = `${PILL_BUTTON} ${PILL_ACTION_LOOK} -my-1 hover:bg-selected active:scale-97 touch:after:absolute touch:after:content-[''] touch:after:-inset-y-2 touch:after:-left-1 touch:after:right-0`
const PILL_CLOSE = `${PILL_BUTTON} grid size-5 rounded-icon place-items-center text-muted-foreground hover:bg-accent hover:text-foreground active:scale-92 touch:after:absolute touch:after:content-[''] touch:after:-inset-y-2.5 touch:after:-left-1.5 touch:after:-right-3.5`
const PILL_CLOSE_MARK =
  "grid size-5 flex-none place-items-center rounded-icon text-muted-foreground transition-[color,background-color] duration-120 ease-out motion-reduce:transition-none group-hover:bg-accent group-hover:text-foreground"
const PILL_TEXT = "min-w-0 flex-1 text-pretty wrap-anywhere"

export const TOAST_TILE_CARD = `${PILL_SURFACE} ${PILL_LINE} gap-2`
export const TOAST_TILE_ACTION = `${PILL_ACTION_LOOK} -my-1`

const TONE_DOT: Record<ToastTone, string | null> = {
  info: null,
  success: "bg-success",
  warning: "bg-warning",
  question: "bg-info",
  error: "bg-destructive",
}

const LINE_COLUMNS = 42
const ACTION_MS = 6000
const WIDE = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]/

export const columns = (text: string): number => [...text].reduce((n, ch) => n + (WIDE.test(ch) ? 2 : 1), 0)

function ToneDot({ tone }: { tone: ToastTone }) {
  const colour = TONE_DOT[tone]
  return colour && <span className={`size-1.5 flex-none rounded-full ${colour}`} aria-hidden="true" />
}

export function ToastPill({
  item,
  icon,
  dismissLabel = "Dismiss",
  onClose,
  onAction,
}: {
  item: ToastItem
  icon?: ReactNode
  dismissLabel?: string
  onClose: () => void
  onAction?: () => void
}) {
  const mark = icon ?? <ToneDot tone={item.tone} />
  const { about } = item
  const multi = about ? !!about.ask : columns(item.text) > LINE_COLUMNS || item.text.includes("\n")
  const shape = multi ? PILL_BLOCK : PILL_LINE

  if (!item.action) {
    return (
      <button
        type="button"
        data-pill-toast
        onClick={onClose}
        className={`${PILL_BASE} ${shape} cursor-pointer text-left focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-ring`}
      >
        {mark}
        <span className={PILL_TEXT}>{item.text}</span>
        <span className={PILL_CLOSE_MARK} aria-hidden="true">
          <Icon name="close" size="xs" />
        </span>
      </button>
    )
  }

  return (
    <div data-pill-toast className={`${PILL_BASE} ${shape}`}>
      {mark}
      {about ? (
        <span className="min-w-0 flex-1">
          <span className="flex">
            <span className="line-clamp-1 min-w-0 wrap-anywhere">{about.name}</span>
            <span className="flex-none whitespace-pre">{` · ${about.state}`}</span>
          </span>
          {about.ask && <span className="line-clamp-2 text-muted-foreground wrap-anywhere">{about.ask}</span>}
        </span>
      ) : (
        <span className={PILL_TEXT}>{item.text}</span>
      )}
      <button type="button" className={PILL_ACTION} onClick={onAction}>
        <span className="block min-w-0 truncate">{item.action.label}</span>
      </button>
      <button type="button" className={PILL_CLOSE} onClick={onClose} aria-label={dismissLabel}>
        <Icon name="close" size="xs" />
      </button>
    </div>
  )
}

export const dismissToast = (id: number | string): void => void sonner.dismiss(id)

export function showToast(
  item: ToastItem,
  options: { duration?: number; icon?: ReactNode; dismissLabel?: string; onGone?: () => void } = {},
): void {
  const gone = () => options.onGone?.()
  const close = () => {
    gone()
    sonner.dismiss(item.id)
  }
  const runAction = () => {
    close()
    item.action?.run()
  }
  sonner.custom(
    () => (
      <ToastPill
        item={item}
        icon={options.icon}
        dismissLabel={options.dismissLabel}
        onClose={close}
        onAction={item.action && runAction}
      />
    ),
    {
      id: item.id,
      duration: options.duration ?? (item.action ? ACTION_MS : undefined),
      onDismiss: gone,
      onAutoClose: gone,
    },
  )
}

const EDGE = 16
const PHONE_TOP = 52
const ROOM = 4
const GAP = 10
const CONTROLS = "button, a[href], input, select, textarea, [contenteditable=true]"
const KEPT = "[data-keep-clear]"
const FIELDS = "input, textarea, [contenteditable=true]"

export function clearOf(
  home: number,
  height: number,
  room: number,
  taken: readonly (readonly [number, number])[],
  kept: readonly (readonly [number, number])[] = [],
): number {
  const at = firstFree(home, height, room, [...kept, ...taken])
  const covers = (spot: number, ranges: typeof kept) =>
    ranges.reduce((sum, [from, to]) => sum + Math.max(0, Math.min(to, spot + height) - Math.max(from, spot)), 0)
  if (covers(at, kept) === 0) return at
  const cost = (spot: number) => covers(spot, kept) * room + covers(spot, taken)
  return [home, ...[...kept, ...taken].flatMap(([from, to]) => [to, from - height])]
    .filter((spot) => spot >= 0 && spot + height <= room)
    .reduce((best, spot) => (cost(spot) < cost(best) ? spot : best), at)
}

function firstFree(home: number, height: number, room: number, taken: readonly (readonly [number, number])[]): number {
  const fits = (at: number) => at + height <= room
  const past = (at: number, gap: number) =>
    Math.max(...taken.filter(([from, to]) => from < at + height + gap && to + gap > at).map(([, to]) => to + gap))
  for (const gap of [ROOM, 0]) {
    let at = home
    for (let next = past(at, gap); next > at; next = past(at, gap)) at = next
    if (fits(at)) return at
  }
  const offTheFirst = past(home, 0)
  return fits(offTheFirst) ? Math.max(home, offTheFirst) : home
}

function formOf(field: HTMLElement): Element | null {
  let el: Element | null = field.closest("form") ?? field.parentElement
  while (el && !el.querySelector("button")) el = el.parentElement
  return el
}

function formsToClear(field: HTMLElement | null): readonly Element[] {
  const dialog = [...document.getElementsByTagName("dialog")]
    .filter((el) => !el.parentElement?.closest(".is-leaving"))
    .at(-1)
  if (dialog) return [dialog]
  const fields = new Set<HTMLElement>([...document.querySelectorAll("textarea")].filter((el) => el.offsetWidth > ROOM))
  if (field?.isConnected) fields.add(field)
  return [...fields].flatMap((el) => formOf(el) ?? [])
}

function useClearOfForm(box: { readonly current: HTMLDivElement | null }, narrow: boolean): number {
  const home = narrow ? PHONE_TOP : EDGE
  const [moved, setMoved] = useState(0)
  useEffect(() => {
    const el = box.current
    if (!el) return
    let field: HTMLElement | null = null
    let timer: ReturnType<typeof setInterval> | undefined
    let seenAt = ""
    let at: number | null = null
    const grown = new ResizeObserver(() => flushSync(place))
    const place = () => {
      const pills = [...el.querySelectorAll<HTMLElement>("[data-visible=true] [data-pill-toast]")]
      if (pills.length === 0) {
        clearInterval(timer)
        timer = undefined
        at = null
        grown.disconnect()
        return
      }
      if (matchMedia("(hover: hover)").matches && el.querySelector("[data-pill-toast]:hover")) return
      const width = Math.max(...pills.map((pill) => pill.offsetWidth))
      const heights = pills.map((pill) => pill.offsetHeight)
      const spread = heights.reduce((sum, each) => sum + each + GAP, -GAP)
      const stacked = Math.max(...heights) + (pills.length - 1) * GAP
      const left = narrow ? (innerWidth - width) / 2 : innerWidth - EDGE - width
      const room = window.visualViewport?.height ?? innerHeight
      const inTheWay = (els: readonly Element[]) =>
        els
          .map((each) => each.getBoundingClientRect())
          .filter((r) => r.width > 0 && r.left < left + width && r.right > left && r.bottom > 0 && r.top < innerHeight)
          .map((r) =>
            narrow ? ([r.top, r.bottom] as const) : ([innerHeight - r.bottom, innerHeight - r.top] as const),
          )
      const taken = inTheWay(formsToClear(field).flatMap((form) => [...form.querySelectorAll(CONTROLS)]))
      const kept = inTheWay([...document.querySelectorAll(KEPT)])
      const now = `${spread} ${taken} ${kept}`
      const still = now === seenAt
      seenAt = now
      const all = [...kept, ...taken]
      const free = (spot: number, high: number) => all.every(([from, to]) => to <= spot || from >= spot + high)
      if (!still && at !== null && free(at, stacked)) return
      const open = clearOf(home, spread, room, taken, kept)
      at = Math.round(free(open, spread) ? open : clearOf(home, stacked, room, taken, kept))
      el.toggleAttribute("data-away", at !== home)
      setMoved(at - home)
    }
    const remember = ({ target }: { target: EventTarget | null }) => {
      if (target instanceof HTMLElement && target.matches(FIELDS) && target.offsetWidth > ROOM) field = target
    }
    const start = () => {
      if (timer || !el.querySelector("[data-pill-toast]")) return
      timer = setInterval(place, 100)
      for (const each of document.querySelectorAll(KEPT)) grown.observe(each)
      place()
    }
    const seen = new MutationObserver(start)
    seen.observe(el, { subtree: true, childList: true })
    document.addEventListener("focusin", remember)
    remember({ target: document.activeElement })
    start()
    return () => {
      seen.disconnect()
      grown.disconnect()
      document.removeEventListener("focusin", remember)
      clearInterval(timer)
    }
  }, [box, narrow, home])
  return home + moved
}

const hosts: symbol[] = []
const hostChanged = new Set<() => void>()

function useFirstHost(): boolean {
  const [me] = useState(() => Symbol("toaster"))
  const [first, setFirst] = useState(false)
  useEffect(() => {
    const check = () => setFirst(hosts[0] === me)
    hosts.push(me)
    hostChanged.add(check)
    for (const each of hostChanged) each()
    return () => {
      hosts.splice(hosts.indexOf(me), 1)
      hostChanged.delete(check)
      for (const each of hostChanged) each()
    }
  }, [me])
  return first
}

export function Toaster(props: { narrow?: boolean; theme?: "light" | "dark" | "system" }) {
  const measured = usePhoneWide()
  const narrow = props.narrow ?? measured
  const first = useFirstHost()
  const box = useRef<HTMLDivElement>(null)
  const at = useClearOfForm(box, narrow)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const sync = () => {
      const width = el.querySelector<HTMLElement>("[data-front=true] [data-pill-toast]")?.offsetWidth
      if (width) el.style.setProperty("--front-toast-width", `${width}px`)
    }
    const seen = new MutationObserver(sync)
    seen.observe(el, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-front"] })
    return () => seen.disconnect()
  }, [])
  return (
    <div ref={box} className="contents">
      {first && (
        <Sonner
          theme={props.theme}
          position={narrow ? "top-center" : "bottom-right"}
          visibleToasts={3}
          gap={GAP}
          className={
            at === (narrow ? PHONE_TOP : EDGE)
              ? "transition-[top,bottom] duration-160 motion-reduce:transition-none"
              : ""
          }
          offset={narrow ? { top: at } : { bottom: at, right: EDGE }}
          mobileOffset={{ top: narrow ? at : PHONE_TOP, left: 12, right: 12 }}
          swipeDirections={narrow ? ["top"] : ["bottom", "right"]}
          style={TOASTER_STYLE}
          toastOptions={{
            unstyled: true,
            className:
              "pointer-events-none [[data-away]_&]:[transition-property:opacity]! [[data-away]_&[data-mounted=false]]:[--y:translateY(0)]! [[data-away]_&[data-removed=true]]:[--y:translateY(0)]! [&[data-visible=true][data-mounted=true][data-removed=false]_[data-pill-toast]]:pointer-events-auto motion-safe:[&[data-removed=false]_[data-pill-toast]]:[transition:opacity_120ms,pointer-events_0s_400ms_allow-discrete] not-narrow:data-[expanded=true]:after:pointer-events-auto flex w-full justify-end narrow:justify-center origin-bottom-right narrow:origin-top [&[data-expanded=false][data-front=false]_[data-pill-toast]]:h-(--front-toast-height) [&[data-expanded=false][data-front=false]_[data-pill-toast]]:w-(--front-toast-width) [&[data-expanded=false][data-front=false]_[data-pill-toast]]:overflow-hidden [&[data-expanded=false][data-front=false]_[data-pill-toast]]:shadow-none [&[data-expanded=false][data-front=false]_[data-pill-toast]>*]:opacity-0",
          }}
        />
      )}
    </div>
  )
}
