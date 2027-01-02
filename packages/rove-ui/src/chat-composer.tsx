import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react"
import { Dots } from "./dots"
import { Icon } from "./icon"
import { focusBoxAfterPress, keepBoxFocus } from "./lib/focus-after-press.ts"
import { Arrive } from "./motion"
import { CLEAR_FILL } from "./recipes"

const BAR_INSET = "px-edge-2"
const FOCUS = "focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-ring"
const PRESS_IN =
  "transition-[scale,background-color,color] duration-120 ease-snap active:scale-92 motion-reduce:transition-none motion-reduce:active:scale-none"
const HIT = "relative touch:after:absolute touch:after:content-[''] touch:after:-inset-1.5"
const FILL = `${CLEAR_FILL} has-[:enabled]:hover:bg-accent has-[:enabled]:hover:text-foreground`
export const CHAT_PANEL =
  "relative flex min-w-0 flex-col rounded-panel border-hairline border-border bg-panel transition-[border-color] duration-120 has-[:is(input,textarea):focus]:border-ring motion-reduce:transition-none"
export const CHAT_BAR = `@container/chatbar flex min-w-0 basis-full items-center gap-1 touch:flex-wrap touch:gap-5 ${BAR_INSET} pb-edge-2`
export const CHAT_BAR_START = "flex min-w-8 flex-1 items-center gap-1 touch:gap-5 empty:min-w-0"
export const CHAT_BAR_END = "flex min-w-0 flex-initial items-center gap-1 touch:ml-auto touch:gap-5"
const CIRCLE = `grid size-8 flex-none cursor-pointer place-items-center rounded-icon border-none p-0 ${HIT} ${PRESS_IN} ${FOCUS} [&_svg]:size-4`
const TOOL = `${CIRCLE} disabled:cursor-default disabled:opacity-40 has-[:disabled]:opacity-40`
export const chatTool = (on = false): string =>
  `${TOOL} ${on ? "bg-primary-soft text-[color-mix(in_oklab,var(--primary)_85%,var(--foreground))]" : FILL}`
export const chatMic = (recording: boolean): string =>
  recording
    ? `flex h-8 flex-none cursor-pointer items-center rounded-control border-none bg-[color-mix(in_oklab,var(--primary)_12%,transparent)] px-3 font-medium text-[color-mix(in_oklab,var(--primary)_85%,var(--foreground))] ${HIT} ${FOCUS} [&_svg]:size-4`
    : chatTool()
const CHIP = `flex h-8 min-w-0 max-w-full flex-initial cursor-pointer items-center gap-1 overflow-hidden rounded-control border-none ${CLEAR_FILL} font-sans text-meta font-medium whitespace-nowrap touch:overflow-visible active:scale-97 aria-expanded:bg-accent aria-expanded:text-foreground disabled:cursor-default disabled:opacity-60 ${HIT} transition-[scale,background-color,color] duration-120 ease-snap motion-reduce:transition-none motion-reduce:active:scale-none ${FOCUS} [&_svg]:block [&_svg]:size-4 [&_svg]:flex-none`
export const CHAT_CHIP = `${CHIP} px-3 has-[>.sr-only]:w-8 has-[>.sr-only]:rounded-icon has-[>.sr-only]:flex-none has-[>.sr-only]:justify-center has-[>.sr-only]:px-0 has-[>[data-engine-chip]]:min-w-8 has-[>[data-engine-chip]]:justify-center has-[>[data-engine-chip]]:rounded-icon has-[>[data-engine-chip]]:px-2`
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
const SEND = CIRCLE
const SEND_TONE = {
  idle: "bg-control text-subtle-foreground",
  ready: "bg-primary text-primary-foreground hover:bg-[color-mix(in_oklab,var(--primary)_88%,var(--foreground))]",
  busy: "bg-primary text-primary-foreground",
  stop: "bg-accent text-foreground hover:bg-selected disabled:opacity-60",
} as const
const SEND_ICON = "motion-safe:animate-pop-in"
type SendFace = "send" | "stop" | "dots"

export function SendOrStop(props: {
  stops: boolean
  ready: boolean
  busy: boolean
  sendLabel: string
  stopLabel: string
  onStop: () => void
  animateSwaps?: boolean
}) {
  const face: SendFace = props.stops ? "stop" : props.ready && props.busy ? "dots" : "send"
  const last = useRef({ face, animate: false })
  if (last.current.face !== face) last.current = { face, animate: props.animateSwaps !== false }
  const pop = last.current.animate ? SEND_ICON : ""
  if (props.stops)
    return (
      <button
        type="button"
        className={`${SEND} ${SEND_TONE.stop}`}
        title={props.stopLabel}
        aria-label={props.stopLabel}
        disabled={props.busy}
        onMouseDown={keepBoxFocus}
        onClick={(event) => {
          focusBoxAfterPress(event.currentTarget)
          props.onStop()
        }}
      >
        <Icon key="stop" name="stop" size="md" className={pop} />
      </button>
    )
  return (
    <button
      type="submit"
      className={`${SEND} ${SEND_TONE[!props.ready ? "idle" : props.busy ? "busy" : "ready"]}`}
      aria-label={props.sendLabel}
      disabled={!props.ready || props.busy}
      onMouseDown={keepBoxFocus}
      onClick={(event) => focusBoxAfterPress(event.currentTarget)}
    >
      {face === "dots" ? <Dots /> : <Icon key="send" name="arrow-up" size="md" className={pop} />}
    </button>
  )
}

const RING_R = 7
const RING_W = 2.5
const RING_LEN = 2 * Math.PI * RING_R

export function ContextWedge(props: { percent: number }) {
  const share = Math.max(0, Math.min(100, props.percent))
  const tone = share >= 90 ? "text-destructive" : share >= 70 ? "text-warning" : ""
  return (
    <svg
      viewBox="0 0 18 18"
      aria-hidden="true"
      className={`-rotate-90 transition-colors duration-180 ease-out motion-reduce:transition-none ${tone}`}
      fill="none"
      stroke="currentColor"
    >
      <circle cx="9" cy="9" r={RING_R} strokeWidth={RING_W} opacity="0.25" />
      {share > 0 && (
        <circle
          cx="9"
          cy="9"
          r={RING_R}
          strokeWidth={RING_W}
          strokeLinecap="round"
          strokeDasharray={`${Math.max(0.01, (share / 100) * RING_LEN - RING_W)} ${RING_LEN}`}
          strokeDashoffset={-RING_W / 2}
          className="transition-[stroke-dasharray] duration-180 ease-snap motion-reduce:transition-none"
        />
      )}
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
  "absolute z-20 flex flex-col overflow-y-auto scrollbar-quiet overscroll-contain rounded-overlay border-hairline border-border bg-popover p-edge-1 font-sans text-body shadow-popover motion-safe:animate-rise-in"
const PICKER = `${PICKER_BOX} inset-x-0 bottom-[calc(100%+8px)] max-h-72`
const PICKER_AT = `${PICKER_BOX} max-w-full`
const PICKER_TALL = 320
const PICKER_SHORT = 240
const PICKER_HEAD = "px-3 pt-2 pb-1 font-sans text-meta font-medium text-subtle-foreground"
const PICKER_LEAD = "grid min-w-5 flex-none place-items-center"
const pickerRow = (on: boolean): string =>
  `flex min-h-8 w-full min-w-0 flex-none cursor-pointer items-center gap-2 rounded-item border-none px-3 py-1 text-left touch:min-h-11 ${on ? "bg-accent text-foreground" : "bg-transparent text-muted-foreground"}`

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
  wide?: boolean
}) {
  const own = useId()
  const id = props.id ?? own
  const list = useRef<HTMLDivElement>(null)
  const hovered = useRef(-1)
  const [spot, setSpot] = useState({ left: 0, bottom: 0, maxHeight: "" })
  const [, relayout] = useState(0)
  const anchor = useRef(props.anchor)
  anchor.current = props.anchor
  const anchored = props.anchor !== undefined
  const tall = props.wide ? PICKER_TALL : PICKER_SHORT
  useLayoutEffect(() => {
    const el = list.current
    const box = (el?.offsetParent as HTMLElement | null)?.getBoundingClientRect()
    if (!anchor.current || !el || !box) return
    const { x, y } = anchor.current()
    const left = Math.round(Math.max(0, Math.min(x - box.left - 12, box.width - el.offsetWidth)))
    const bottom = Math.round(box.bottom - y + 4)
    const room = Math.floor(y - (window.visualViewport?.offsetTop ?? 0) - 12)
    const maxHeight = `max(88px, min(${tall}px, calc(${room}px - var(--chat-top, 0px))))`
    if (left !== spot.left || bottom !== spot.bottom || maxHeight !== spot.maxHeight)
      setSpot({ left, bottom, maxHeight })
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
      className={props.anchor === undefined ? PICKER : `${PICKER_AT} ${props.wide ? "w-96" : "w-72"}`}
      style={props.anchor === undefined ? undefined : spot}
      data-tp-part="composer-picker"
    >
      {props.rows.length === 0 && <p className="m-0 px-3 py-2 text-meta text-subtle-foreground">{props.empty}</p>}
      {props.rows.map((row, i) => (
        <div key={row.key} className="contents">
          {row.head && <div className={PICKER_HEAD}>{row.head}</div>}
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
            {(row.lead || row.session) && <span className={PICKER_LEAD}>{row.lead ?? <Icon name="at" />}</span>}
            <span
              className="min-w-0 max-w-[60%] flex-none truncate font-medium text-foreground"
              data-tip={row.name}
              data-tip-cut=""
            >
              {row.name}
            </span>
            <span
              className="min-w-0 flex-auto truncate text-meta text-subtle-foreground"
              data-tip={row.note}
              data-tip-cut=""
            >
              {row.note}
            </span>
            {row.trail}
          </button>
        </div>
      ))}
    </div>
  )
}

export const GATE_STACK = "flex flex-col gap-2 px-0.5 py-2"

const QUEUE_TRAY =
  "hidden min-w-0 basis-full scroll-py-9 overflow-y-auto scrollbar-none overscroll-contain max-h-[104px] touch:max-h-[168px] has-[li,p,output]:block"
const QUEUE_FADE = {
  none: "",
  top: "mask-[linear-gradient(to_bottom,transparent,black_1.75rem)]",
  bottom: "mask-[linear-gradient(to_bottom,black_calc(100%-1.75rem),transparent)]",
  both: "mask-[linear-gradient(to_bottom,transparent,black_1.75rem,black_calc(100%-1.75rem),transparent)]",
} as const
const QUEUE_ROW =
  "group/queued flex min-h-7 min-w-0 items-center gap-2 pr-3.5 pl-3 font-sans text-body leading-5 text-muted-foreground touch:min-h-11 touch:py-1 touch:pr-2.5"
const QUEUE_CLOCK = "flex flex-none text-subtle-foreground [&_svg]:size-4"
const QUEUE_TOOL = `relative grid size-6 flex-none cursor-pointer place-items-center rounded-icon border-none bg-transparent p-0 text-subtle-foreground hover:bg-accent hover:text-foreground ${HIT} touch:size-8 ${PRESS_IN} ${FOCUS} [&_svg]:size-4`
const QUEUE_TOOLS =
  "flex flex-none items-center gap-1 opacity-50 transition-opacity duration-120 group-focus/queued:opacity-100 group-has-focus/queued:opacity-100 group-hover/queued:opacity-100 touch:gap-3 touch:opacity-100 motion-reduce:transition-none"

export function QueueTray({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [fade, setFade] = useState<keyof typeof QUEUE_FADE>("none")
  useEffect(() => {
    const el = box.current
    if (!el) return
    const look = () => {
      const top = el.scrollTop > 1
      const bottom = el.scrollHeight - el.scrollTop - el.clientHeight > 1
      setFade(top ? (bottom ? "both" : "top") : bottom ? "bottom" : "none")
    }
    const count = () => el.querySelectorAll("li:not([inert])").length
    let last = count()
    let added = false
    const settle = () => {
      if (added) el.scrollTop = el.scrollHeight
      look()
    }
    const sizes = new ResizeObserver(settle)
    const rows = new MutationObserver(() => {
      const now = count()
      if (now !== last) added = now > last && last > 0
      last = now
      for (const list of el.children) sizes.observe(list)
      settle()
    })
    const own = () => {
      added = false
    }
    sizes.observe(el)
    for (const list of el.children) sizes.observe(list)
    rows.observe(el, { childList: true, subtree: true })
    el.addEventListener("scroll", look, { passive: true })
    el.addEventListener("wheel", own, { passive: true })
    el.addEventListener("touchstart", own, { passive: true })
    return () => {
      sizes.disconnect()
      rows.disconnect()
      el.removeEventListener("scroll", look)
      el.removeEventListener("wheel", own)
      el.removeEventListener("touchstart", own)
    }
  }, [])
  return (
    <div ref={box} className={`${QUEUE_TRAY} ${QUEUE_FADE[fade]}`} data-tp-part="composer-queued">
      {children}
    </div>
  )
}

export interface QueueTag {
  readonly label: string
  readonly plain?: boolean
  readonly warn?: boolean
}

function stepOff(button: HTMLElement): void {
  const rows = [...(button.closest("ul")?.querySelectorAll<HTMLElement>("li:not([inert])") ?? [])]
  const at = rows.findIndex((row) => row.contains(button))
  const next = [...rows.slice(at + 1), ...rows.slice(0, at).reverse()]
    .map((row) => row.querySelector<HTMLElement>("button:last-child"))
    .find(Boolean)
  const target = next ?? button.closest("form")?.querySelector("textarea")
  target?.focus()
}

export function QueueRows<T extends { readonly id: string; readonly text: string; readonly pending?: boolean }>(props: {
  items: readonly T[]
  name?: string
  tag: string | ((item: T) => string | QueueTag)
  fixed?: (item: T) => boolean
  editLabel?: string
  removeLabel?: string
  onEdit?: (item: T) => void
  canEdit?: (item: T) => boolean
  onRemove?: (item: T) => void
  canRemove?: (item: T) => boolean
  busy?: (item: T) => "edit" | "remove" | null
  nowLabel?: string
  onNow?: (item: T) => void
  canNow?: (item: T) => boolean
  before?: (item: T) => ReactNode
  show?: (item: T) => ReactNode
}) {
  const { onEdit, onRemove, onNow } = props
  const own = useId()
  const count = new Map<string, number>()
  const rows = props.items.map((item) => {
    const nth = (count.get(item.text) ?? 0) + 1
    count.set(item.text, nth)
    const tag = typeof props.tag === "function" ? props.tag(item) : props.tag
    const busy = props.busy?.(item) ?? null
    return {
      item,
      busy,
      tag: typeof tag === "string" ? ({ label: tag } as QueueTag) : tag,
      key: `${nth} ${item.text}`,
    }
  })
  const now = useRef<readonly string[]>([])
  const shown = useRef<ReadonlySet<string> | null>(null)
  const fresh = useRef(new Set<string>())
  now.current = rows.map((row) => row.key)
  for (const { key } of rows) if (shown.current && !shown.current.has(key)) fresh.current.add(key)
  useLayoutEffect(() => {
    shown.current = new Set(now.current)
    for (const key of fresh.current) if (!shown.current.has(key)) fresh.current.delete(key)
  })
  return (
    <ul className="m-0 flex min-w-0 list-none flex-col p-0" data-tp-part="composer-queue" aria-label={props.name}>
      {rows.map(({ item, busy, tag, key }) => (
        <Arrive key={key} as="li" plain blank fresh={fresh.current.has(key)} leave={() => !now.current.includes(key)}>
          <div className={QUEUE_ROW}>
            <span
              className={`${QUEUE_CLOCK} ${tag.warn ? "text-warning" : ""}`}
              {...(tag.plain ? { role: "img", "aria-label": tag.label, title: tag.label } : { "aria-hidden": true })}
            >
              <Icon name="clock" />
            </span>
            {props.before?.(item)}
            <span
              className={`line-clamp-1 min-w-0 flex-auto wrap-anywhere touch:line-clamp-2 ${item.pending ? "text-subtle-foreground" : ""}`}
              id={`${own}${item.id}`}
              data-tip={item.text}
              data-tip-cut=""
            >
              {!tag.plain && (
                <span
                  className={`mr-2 text-meta ${tag.warn ? "text-warning" : "text-subtle-foreground"}`}
                  data-queue-tag=""
                >
                  {tag.label}
                </span>
              )}
              {props.show?.(item) ?? item.text}
            </span>
            <span className={QUEUE_TOOLS}>
              {onNow && (props.canNow ? props.canNow(item) : !props.fixed?.(item)) && (
                <button
                  type="button"
                  className={QUEUE_TOOL}
                  title={props.nowLabel}
                  aria-label={props.nowLabel}
                  aria-describedby={`${own}${item.id}`}
                  data-tp-part="queue-send-now"
                  onMouseDown={keepBoxFocus}
                  onClick={() => onNow(item)}
                >
                  <Icon name="arrow-up" size="md" />
                </button>
              )}
              {onRemove && !props.fixed?.(item) && props.canRemove?.(item) !== false && (
                <>
                  {onEdit && props.canEdit?.(item) !== false && (
                    <button
                      type="button"
                      className={QUEUE_TOOL}
                      title={props.editLabel}
                      aria-label={props.editLabel}
                      aria-describedby={`${own}${item.id}`}
                      aria-busy={busy === "edit" || undefined}
                      onClick={() => {
                        if (busy === null) onEdit(item)
                      }}
                    >
                      {busy === "edit" ? (
                        <>
                          <span className="[animation:fade-out_120ms_ease-in_300ms_forwards]">
                            <Icon name="edit" size="md" />
                          </span>
                          <span className="absolute inset-0 grid place-items-center [animation:fade-in_140ms_ease-out_300ms_backwards]">
                            <Dots />
                          </span>
                        </>
                      ) : (
                        <Icon name="edit" size="md" />
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    className={QUEUE_TOOL}
                    title={props.removeLabel}
                    aria-label={props.removeLabel}
                    aria-describedby={`${own}${item.id}`}
                    aria-busy={busy === "remove" || undefined}
                    onKeyDown={(event) => event.repeat && event.preventDefault()}
                    onClick={(event) => {
                      if (busy !== null) return
                      if (event.detail === 0) stepOff(event.currentTarget)
                      else focusBoxAfterPress(event.currentTarget)
                      onRemove(item)
                    }}
                  >
                    {busy === "remove" ? (
                      <>
                        <span className="[animation:fade-out_120ms_ease-in_300ms_forwards]">
                          <Icon name="close" size="md" />
                        </span>
                        <span className="absolute inset-0 grid place-items-center [animation:fade-in_140ms_ease-out_300ms_backwards]">
                          <Dots />
                        </span>
                      </>
                    ) : (
                      <Icon name="close" size="md" />
                    )}
                  </button>
                </>
              )}
            </span>
          </div>
        </Arrive>
      ))}
    </ul>
  )
}

const JUMP = `mx-auto mb-2 flex h-8 cursor-pointer items-center gap-1 rounded-control border-hairline border-border bg-popover pr-4 pl-3 font-sans text-meta font-medium text-foreground shadow-popover hover:bg-control ${HIT} transition-[scale,background-color] duration-120 ease-snap active:scale-97 motion-reduce:transition-none motion-reduce:active:scale-none motion-safe:animate-rise-in ${FOCUS} [&_svg]:size-3.5 [&_svg]:text-muted-foreground`

export function JumpToLatest(props: { label: string; onClick: () => void }) {
  return (
    <button type="button" className={JUMP} onClick={props.onClick}>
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
