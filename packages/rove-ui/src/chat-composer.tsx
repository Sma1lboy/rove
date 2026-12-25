import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react"
import { Icon } from "./icon"

const BAR_INSET = "px-1"
export const CHAT_BAR = `@container/chatbar flex min-w-0 basis-full items-center gap-0.5 touch:flex-wrap touch:gap-5 ${BAR_INSET} pb-1`
export const CHAT_BAR_START = "flex min-w-8 flex-1 items-center gap-0.5 touch:gap-5 empty:min-w-0"
export const CHAT_BAR_END = "flex min-w-0 flex-initial items-center gap-0.5 touch:ml-auto touch:gap-5"
const TOOL =
  "relative grid size-8 flex-none cursor-pointer place-items-center rounded-md border-none bg-transparent p-0 touch:after:absolute touch:after:content-[''] touch:after:-inset-1.5 transition-colors duration-120 disabled:cursor-default disabled:opacity-40 has-[:disabled]:opacity-40 [&_svg]:size-4"
export const chatTool = (on = false): string =>
  `${TOOL} ${on ? "text-primary" : "text-muted-foreground enabled:hover:bg-accent enabled:hover:text-foreground has-[:enabled]:hover:bg-accent"}`
export const chatMic = (recording: boolean): string =>
  recording
    ? "relative flex h-8 flex-none cursor-pointer items-center rounded-md border-none bg-primary-soft px-2 text-primary touch:after:absolute touch:after:content-[''] touch:after:-inset-1.5 [&_svg]:size-4"
    : chatTool()
export const CHAT_CHIP =
  "relative flex h-8 min-w-0 max-w-full flex-initial cursor-pointer items-center gap-1.5 overflow-hidden touch:overflow-visible touch:after:absolute touch:after:content-[''] touch:after:-inset-1.5 rounded-md border-none bg-transparent px-2 font-sans text-meta text-muted-foreground whitespace-nowrap transition-[scale,background-color,color] duration-120 ease-snap hover:bg-accent hover:text-foreground active:scale-97 active:bg-accent active:text-foreground aria-expanded:bg-accent aria-expanded:text-foreground disabled:cursor-default disabled:opacity-60 motion-reduce:transition-none motion-reduce:active:scale-none [&_svg]:block [&_svg]:size-4 [&_svg]:flex-none"
export const CHAT_CHIP_WRAP = "group/chip relative inline-flex min-w-0 max-w-full flex-initial"
export const CHAT_ENGINE_TEXT = "min-w-0 truncate font-sans text-meta leading-4"
export const CHAT_ENGINE_FULL = `${CHAT_ENGINE_TEXT} @max-[30rem]/chatbar:hidden`
export const CHAT_ENGINE_COMPACT = `${CHAT_ENGINE_TEXT} hidden @max-[30rem]/chatbar:block`

export function ChatChip(props: { icon: ReactNode; label: string; title: string; part: string; onClick: () => void }) {
  return (
    <button type="button" className={CHAT_CHIP} title={props.title} data-tp-part={props.part} onClick={props.onClick}>
      {props.icon}
      <span className="sr-only">{props.label}</span>
    </button>
  )
}
const SEND =
  "relative grid size-8 flex-none cursor-pointer place-items-center rounded-full border-none p-0 touch:after:absolute touch:after:content-[''] touch:after:-inset-1.5 transition-[scale,background-color,color] duration-120 active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-none [&_svg]:size-4"

export function SendOrStop(props: {
  stops: boolean
  ready: boolean
  busy: boolean
  sendLabel: string
  stopLabel: string
  onStop: () => void
}) {
  if (props.stops)
    return (
      <button
        type="button"
        className={`${SEND} bg-accent text-foreground`}
        title={props.stopLabel}
        aria-label={props.stopLabel}
        disabled={props.busy}
        onClick={props.onStop}
      >
        <Icon name="stop" size="md" />
      </button>
    )
  return (
    <button
      type="submit"
      className={`${SEND} ${props.ready ? "bg-primary text-primary-foreground" : "bg-accent text-subtle-foreground"}`}
      title={props.sendLabel}
      aria-label={props.sendLabel}
      disabled={!props.ready || props.busy}
    >
      <Icon name="arrow-up" size="md" />
    </button>
  )
}

const RING_R = 7
const WEDGE_R = 3
const WEDGE_LEN = 2 * Math.PI * WEDGE_R

export function ContextWedge(props: { percent: number }) {
  const share = Math.max(0, Math.min(100, props.percent))
  const tone = share >= 90 ? "text-destructive" : share >= 70 ? "text-warning" : ""
  return (
    <svg viewBox="0 0 18 18" aria-hidden="true" className={`-rotate-90 ${tone}`}>
      <circle cx="9" cy="9" r={RING_R} fill="none" stroke="currentColor" strokeWidth="1.5" opacity="0.4" />
      <circle
        cx="9"
        cy="9"
        r={WEDGE_R}
        fill="none"
        stroke="currentColor"
        strokeWidth={WEDGE_R * 2}
        strokeDasharray={`${(share / 100) * WEDGE_LEN} ${WEDGE_LEN}`}
      />
    </svg>
  )
}

export function ContextRing(props: { percent: number; label: string; onClick: () => void }) {
  return (
    <button type="button" className={chatTool()} title={props.label} aria-label={props.label} onClick={props.onClick}>
      <ContextWedge percent={props.percent} />
    </button>
  )
}

const PICKER_BOX =
  "absolute bottom-[calc(100%+6px)] z-20 flex flex-col overflow-y-auto rounded-md border-hairline border-border bg-popover p-1 font-sans text-body shadow-popover"
const PICKER = `${PICKER_BOX} inset-x-0 max-h-72`
const PICKER_AT =
  "absolute z-20 flex max-h-60 w-72 max-w-full flex-col overflow-y-auto rounded-md border-hairline border-border bg-popover p-1 font-sans text-body shadow-popover motion-safe:animate-fade-in"
const pickerRow = (on: boolean): string =>
  `flex min-h-7 w-full min-w-0 flex-none cursor-pointer items-center gap-2 rounded-sm border-none px-2 py-1 text-left ${on ? "bg-accent text-foreground" : "bg-transparent text-muted-foreground"}`

export interface PickerRow {
  readonly key: string
  readonly head?: string
  readonly name: string
  readonly note: string
  readonly session: boolean
  readonly lead?: ReactNode
  readonly trail?: ReactNode
  readonly dim?: boolean
}

export const pickerOptionId = (list: string, index: number): string => `${list}-${index}`

export function PickerMenu(props: {
  rows: readonly PickerRow[]
  at: number
  empty: string
  id?: string
  onHover: (index: number) => void
  onPick: (index: number) => void
  anchor?: () => { x: number; y: number }
}) {
  const own = useId()
  const id = props.id ?? own
  const list = useRef<HTMLDivElement>(null)
  const hovered = useRef(-1)
  const [spot, setSpot] = useState({ left: 0, bottom: 0 })
  const [, relayout] = useState(0)
  const anchor = useRef(props.anchor)
  anchor.current = props.anchor
  const anchored = props.anchor !== undefined
  useLayoutEffect(() => {
    const el = list.current
    const box = (el?.offsetParent as HTMLElement | null)?.getBoundingClientRect()
    if (!anchor.current || !el || !box) return
    const { x, y } = anchor.current()
    const left = Math.round(Math.max(0, Math.min(x - box.left - 12, box.width - el.offsetWidth)))
    const bottom = Math.round(box.bottom - y + 4)
    if (left !== spot.left || bottom !== spot.bottom) setSpot({ left, bottom })
  })
  useEffect(() => {
    if (!anchored) return
    const again = () => relayout((n) => n + 1)
    const box = list.current?.offsetParent
    const grow = new ResizeObserver(again)
    if (box) grow.observe(box)
    window.addEventListener("resize", again)
    window.addEventListener("scroll", again, true)
    return () => {
      grow.disconnect()
      window.removeEventListener("resize", again)
      window.removeEventListener("scroll", again, true)
    }
  }, [anchored])
  useEffect(() => {
    if (props.at !== hovered.current) list.current?.querySelector("[data-on]")?.scrollIntoView({ block: "nearest" })
    hovered.current = -1
  }, [props.at])
  return (
    <div
      ref={list}
      id={id}
      className={props.anchor === undefined ? PICKER : PICKER_AT}
      style={props.anchor === undefined ? undefined : spot}
      data-tp-part="composer-picker"
    >
      {props.rows.length === 0 && <p className="m-0 px-2 py-1.5 text-meta text-subtle-foreground">{props.empty}</p>}
      {props.rows.map((row, i) => (
        <div key={row.key} className="contents">
          {row.head && <div className="px-2 pt-1.5 pb-1 font-sans text-meta text-subtle-foreground">{row.head}</div>}
          <button
            type="button"
            id={pickerOptionId(id, i)}
            tabIndex={-1}
            className={`${pickerRow(i === props.at)} ${row.dim ? "opacity-60" : ""}`}
            data-on={i === props.at || undefined}
            onMouseDown={(e) => e.preventDefault()}
            onMouseMove={() => {
              if (i === props.at) return
              hovered.current = i
              props.onHover(i)
            }}
            onClick={() => props.onPick(i)}
          >
            {row.lead ?? (row.session && <Icon name="at" />)}
            <span className="min-w-0 max-w-[60%] flex-none truncate text-foreground">{row.name}</span>
            <span className="min-w-0 flex-auto truncate text-meta text-subtle-foreground">{row.note}</span>
            {row.trail}
          </button>
        </div>
      ))}
    </div>
  )
}

export const GATE_STACK = "flex flex-col gap-1.5 px-0.5 pb-1.5"

export function QueueRows<T extends { readonly id: string; readonly text: string; readonly pending?: boolean }>(props: {
  items: readonly T[]
  tag: ReactNode | ((item: T) => ReactNode)
  fixed?: (item: T) => boolean
  editLabel?: string
  removeLabel?: string
  onEdit?: (item: T) => void
  canEdit?: (item: T) => boolean
  onRemove?: (item: T) => void
  nowLabel?: string
  onNow?: (item: T) => void
  canNow?: (item: T) => boolean
  before?: (item: T) => ReactNode
}) {
  const { onEdit, onRemove, onNow } = props
  if (props.items.length === 0) return null
  return (
    <ul
      className={`m-0 flex min-w-0 max-w-full basis-full list-none flex-col gap-0.5 ${BAR_INSET} pt-1 pb-0`}
      data-tp-part="composer-queue"
    >
      {props.items.map((item) => (
        <li
          key={item.id}
          className={`flex min-h-8 min-w-0 items-center gap-1.5 rounded-sm bg-accent pl-2 font-sans text-meta text-muted-foreground ${onNow || item.pending ? "motion-safe:animate-fade-in" : ""} ${(onNow || onRemove) && !props.fixed?.(item) ? "" : "pr-2"}`}
        >
          <span className="flex-none font-mono text-subtle-foreground">
            {typeof props.tag === "function" ? props.tag(item) : props.tag}
          </span>
          {props.before?.(item)}
          <span className="min-w-0 flex-auto truncate">{item.text}</span>
          {onNow && (props.canNow ? props.canNow(item) : !props.fixed?.(item)) && (
            <button
              type="button"
              className={chatTool()}
              title={props.nowLabel}
              aria-label={props.nowLabel}
              data-tp-part="queue-send-now"
              onClick={() => onNow(item)}
            >
              <Icon name="arrow-up" size="md" />
            </button>
          )}
          {onRemove && !props.fixed?.(item) && (
            <>
              {onEdit && props.canEdit?.(item) !== false && (
                <button
                  type="button"
                  className={chatTool()}
                  title={props.editLabel}
                  aria-label={props.editLabel}
                  onClick={() => onEdit(item)}
                >
                  <Icon name="edit" size="md" />
                </button>
              )}
              <button
                type="button"
                className={chatTool()}
                title={props.removeLabel}
                aria-label={props.removeLabel}
                onClick={() => onRemove(item)}
              >
                <Icon name="close" size="md" />
              </button>
            </>
          )}
        </li>
      ))}
    </ul>
  )
}

export function JumpToLatest(props: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className="mx-auto mb-1.5 flex h-7 cursor-pointer items-center gap-1 rounded-full border-hairline border-border bg-popover px-2.5 font-sans text-meta text-muted-foreground shadow-popover hover:text-foreground motion-safe:animate-fade-in [&_svg]:size-3.5"
      onClick={props.onClick}
    >
      <Icon name="arrow-down" />
      {props.label}
    </button>
  )
}

export function ChatBar(props: { lead?: ReactNode; start: ReactNode; end: ReactNode }) {
  return (
    <div className={CHAT_BAR} data-tp-part="composer-toolbar">
      {props.lead}
      <div className={CHAT_BAR_START}>{props.start}</div>
      <div className={CHAT_BAR_END}>{props.end}</div>
    </div>
  )
}
