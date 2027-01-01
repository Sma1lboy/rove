import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { CountBadge } from "@sma1lboy/rove-ui/count-badge.tsx"
import { GLASS_HOVER, GLASS_HOVER_IN, PRESS, SQUARE_BAR, glass } from "@sma1lboy/rove-ui/glass.ts"
import { haptic } from "@sma1lboy/rove-ui/haptic.ts"
import { Icon, type IconName } from "@sma1lboy/rove-ui/icon.tsx"
import {
  PHONE_LIST,
  PHONE_LIST_UP,
  PHONE_LIST_UP_HEAD,
  type PhoneAction,
  PhoneBar,
  PhoneTitle,
} from "@sma1lboy/rove-ui/phone.tsx"
import { EASE_COLORS } from "@sma1lboy/rove-ui/recipes.ts"
import {
  type ComponentProps,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type Ref,
  type UIEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react"
import { createStore, useStore } from "../../store.ts"
import { PlusGlyph } from "../controls/nav-button.tsx"
import { termKey } from "../shell/shell.ts"
import { playTabIcon } from "./tab-motion.ts"

export interface PhoneBarSpec {
  readonly wide?: { label: string; note?: string; onClick: () => void }
  readonly action?: PhoneAction
}

const barSpec = createStore<PhoneBarSpec | null>(null)

export function usePhoneBar(spec: PhoneBarSpec | null): void {
  useLayoutEffect(() => barSpec.set(spec))
  useLayoutEffect(() => () => barSpec.set(null), [])
}

const BAR_LIFT = "pb-[max(8px,calc(12px_-_env(safe-area-inset-bottom)))]"
export const PHONE_ACTION_ROW = `flex flex-none px-3 pt-2 ${BAR_LIFT}`

const COVER_GAP = "before:absolute before:inset-x-0 before:top-6 before:bottom-0 before:bg-background"
const SINK = "duration-180 ease-snap motion-reduce:transition-none"
const FADE_OUT_MS = 80
const FADE_IN_MS = 120
const contentKey = (spec: PhoneBarSpec): string =>
  spec.wide ? `w${spec.wide.label}\0${spec.wide.note ?? ""}` : `a${spec.action?.label}\0${spec.action?.tone ?? ""}`

function BarContent({ spec }: { spec: PhoneBarSpec }) {
  if (spec.wide)
    return (
      <span className="flex h-full min-w-0 items-center gap-1 px-3 font-sans">
        <span className="flex flex-none text-primary">
          <PlusGlyph />
        </span>
        <span className="min-w-0 truncate text-body font-semibold text-foreground">{spec.wide.label}</span>
        {spec.wide.note && <span className="ml-auto flex-none text-meta text-muted-foreground">{spec.wide.note}</span>}
      </span>
    )
  const accent = spec.action?.tone === "accent"
  return (
    <span
      className={`grid h-full place-items-center px-3 font-sans text-body font-semibold ${accent ? "text-background" : "text-foreground"}`}
    >
      <span className="max-w-full truncate">{spec.action?.label}</span>
    </span>
  )
}

export function PhoneBarHost({ show }: { show: boolean }) {
  const spec = useStore(barSpec)
  const bar = useRef<HTMLDivElement>(null)
  const [shown, setShown] = useState(show)
  useLayoutEffect(() => {
    if (show === shown) return
    let live = true
    const panel = show && barSpec.get() ? bar.current?.parentElement?.querySelector(":scope > main") : null
    const landed = (panel?.getAnimations() ?? []).map((a) => a.finished)
    Promise.allSettled(landed).then(() => live && setShown(show))
    return () => {
      live = false
    }
  }, [show, shown])

  const want = shown ? spec : null
  const wantKey = want ? contentKey(want) : null
  const [key, setKey] = useState(wantKey)
  const keep = useRef<PhoneBarSpec | null>(null)
  const next = useRef<PhoneBarSpec | null>(null)
  if (want) next.current = want
  if (want && wantKey === key) keep.current = want
  const drawn = keep.current
  const content = useRef<HTMLSpanElement>(null)
  const busy = useRef(false)
  const faded = useRef(false)

  useLayoutEffect(() => {
    if (!want || wantKey === key || busy.current) return
    const swap = () => {
      keep.current = next.current
      setKey(next.current ? contentKey(next.current) : null)
    }
    const up = bar.current && Number(getComputedStyle(bar.current).opacity) > 0.5
    if (!up || !content.current || matchMedia("(prefers-reduced-motion: reduce)").matches) return swap()
    busy.current = true
    content.current.animate({ opacity: [1, 0] }, { duration: FADE_OUT_MS, fill: "forwards" }).finished.finally(() => {
      busy.current = false
      faded.current = true
      swap()
    })
  })
  // biome-ignore lint/correctness/useExhaustiveDependencies: fades the new content in once its key lands
  useLayoutEffect(() => {
    if (!faded.current) return
    faded.current = false
    content.current?.animate({ opacity: [0, 1] }, { duration: FADE_IN_MS, easing: "ease-out" })
  }, [key])

  if (!drawn) return null
  const accent = drawn.action?.tone === "accent"
  const onPress = drawn.wide?.onClick ?? drawn.action?.onClick
  return (
    <div
      className={`pointer-events-none absolute inset-x-0 bottom-0 z-2 col-1 row-1 flex items-end gap-2 px-4 ${BAR_LIFT} transition-[translate,opacity] ${SINK} ${accent ? COVER_GAP : ""} ${want ? "" : "translate-y-4 opacity-0"}`}
      ref={bar}
      inert={!want}
      data-bottom-bar
    >
      <button
        type="button"
        disabled={drawn.action?.disabled}
        className={`group/glass pointer-events-auto relative h-13 min-w-0 flex-1 cursor-pointer disabled:opacity-50 ${PRESS}`}
        onClick={() => {
          haptic()
          onPress?.()
        }}
      >
        <span
          className={`absolute inset-0 ${SQUARE_BAR} ${GLASS_HOVER_IN} ${accent ? "bg-primary shadow-popover" : glass()}`}
        />
        <span key={key} ref={content} className="relative block h-full">
          <BarContent spec={drawn} />
        </span>
      </button>
    </div>
  )
}

export function PhoneBarTitle({ title, onMenu }: { title: string; onMenu: (e: MouseEvent) => void }) {
  return (
    <Button
      variant="row"
      className="flex h-11 min-w-0 flex-1 cursor-pointer items-center gap-1 text-left font-sans text-body text-foreground"
      aria-haspopup="menu"
      data-session-title
      onClick={onMenu}
      onContextMenu={onMenu}
    >
      <span className="min-w-0 truncate">{title}</span>
      <Icon name="chevron-down" size="sm" className="flex-none text-muted-foreground" />
    </Button>
  )
}

const keptScroll = new Map<string, number>()

const HEAD_AT_PX = 36
const BAR_GLASS =
  "bg-background/75 backdrop-blur-lg backdrop-saturate-150 opaque:bg-background opaque:backdrop-filter-none"
export const PHONE_HEAD_ROW = "absolute inset-x-3 top-0 z-2 pt-[calc(var(--bar-top,0px)+--spacing(2))]"
export const PHONE_HEAD_ROOT =
  "[--head-h:calc(var(--bar-top,0px)+--spacing(2))] has-[[data-refresh-rove]]:[--head-h:calc(var(--bar-top,0px)+--spacing(15))]"
export const PHONE_HEAD_PUSHED = "[--head-h:calc(var(--bar-top,0px)+--spacing(15))]"
export const PHONE_FLOAT_BUTTON =
  "pointer-events-none absolute right-4 bottom-[calc(var(--tabs-h,0px)+--spacing(3))] z-2"

const PHONE_FOOT =
  "pointer-events-none absolute inset-x-3 bottom-[calc(var(--tabs-h,0px)+--spacing(3))] z-2 flex keyboard:hidden"

export const PHONE_FOOT_SWITCH = `pointer-events-auto w-full overflow-hidden rounded-[min(var(--radius-control)_+_4px,var(--radius-panel)_+_6px)] ${glass()}`

export function PhoneFootButton({ onClick, ...rest }: Omit<ComponentProps<"button">, "type" | "className">) {
  return (
    <button
      type="button"
      className={`pointer-events-auto ml-auto inline-flex h-11 cursor-pointer items-center rounded-full px-4 font-sans text-body font-semibold text-foreground ${glass()} ${GLASS_HOVER} ${PRESS}`}
      onClick={(event) => {
        haptic()
        onClick?.(event)
      }}
      {...rest}
    />
  )
}

export const PHONE_FLOAT_SEARCH = `sticky bottom-[calc(var(--tabs-h,0px)+--spacing(3))] z-2 mt-auto mb-[calc(--spacing(3)-var(--list-end,2rem))] rounded-full ${glass()}`

export const PHONE_UNDER_TABS = "relative -mb-(--tabs-h,0px) pb-0!"
export const PHONE_UNDER_BARS = `${PHONE_UNDER_TABS} -mt-(--bar-top,0px) pt-0!`

const fromTop = (el: HTMLElement, up: boolean): number =>
  up ? el.scrollHeight - el.clientHeight + el.scrollTop : el.scrollTop

export function usePhoneScroll(keep?: string, up = false) {
  const ref = useRef<HTMLDivElement>(null)
  const [scrolled, setScrolled] = useState(false)
  useLayoutEffect(() => {
    if (!ref.current) return
    if (keep) ref.current.scrollTop = keptScroll.get(keep) ?? 0
  }, [keep])
  useLayoutEffect(() => {
    if (ref.current) setScrolled(fromTop(ref.current, up) > HEAD_AT_PX)
  })
  const onScroll = (e: UIEvent<HTMLElement>) => {
    if (keep) keptScroll.set(keep, e.currentTarget.scrollTop)
    setScrolled(fromTop(e.currentTarget, up) > HEAD_AT_PX)
  }
  return { ref, scrolled, onScroll }
}

const HEAD_SIDE_PX = 64
const HEAD_TOOLS_ROOM_PX = 24

export function PhoneHead({
  title,
  scrolled,
  fill,
  side = 0,
}: { title: string; scrolled: boolean; fill?: boolean; side?: number }) {
  return (
    <div
      aria-hidden
      className={`pointer-events-none absolute inset-x-0 top-0 z-1 box-content flex items-center justify-center border-b-hairline border-border px-16 pt-[var(--bar-top,0px)] transition-opacity duration-150 motion-reduce:transition-none ${BAR_GLASS} ${fill ? "h-15" : "h-13"} ${scrolled ? "" : "opacity-0"}`}
      style={side > HEAD_SIDE_PX ? { paddingInline: side } : undefined}
      data-phone-head={scrolled ? "small" : "large"}
    >
      <span className={`${fill ? "" : "translate-y-1"} truncate font-sans text-title font-semibold text-foreground`}>
        {title}
      </span>
    </div>
  )
}

export function PhoneScreen(props: {
  title: string
  back: { label: string; onClick: () => void }
  scrollRef?: { current: HTMLDivElement | null }
  children: ReactNode
}) {
  const { ref, scrolled, onScroll } = usePhoneScroll()
  return (
    <div
      className={`relative isolate flex min-h-0 flex-1 flex-col px-1 ${PHONE_HEAD_PUSHED} [--bar-top:env(safe-area-inset-top)] [--tabs-h:env(safe-area-inset-bottom)]`}
    >
      <PhoneHead title={props.title} scrolled={scrolled} />
      <div className={PHONE_HEAD_ROW}>
        <PhoneBar back={props.back} />
      </div>
      <div
        ref={(el) => {
          ref.current = el
          if (props.scrollRef) props.scrollRef.current = el
        }}
        className={PHONE_LIST}
        onScroll={onScroll}
      >
        <PhoneTitle>{props.title}</PhoneTitle>
        {props.children}
      </div>
    </div>
  )
}

const pageHead = createStore<{
  readonly title: string
  readonly scrolled: boolean
  readonly fill?: boolean
  readonly side?: number
} | null>(null)

export function PhonePageHead() {
  const head = useStore(pageHead)
  return head && <PhoneHead {...head} />
}

export function PhonePage(props: {
  title: string
  trailing?: ReactNode
  note?: ReactNode
  primary?: { label: string; onClick: () => void }
  action?: PhoneAction
  rootRef?: Ref<HTMLDivElement>
  onKeyDown?: (e: KeyboardEvent<HTMLDivElement>) => void
  keep?: string
  fill?: boolean
  sink?: boolean
  up?: boolean
  foot?: ReactNode
  children: ReactNode
}) {
  usePhoneBar(props.primary ? { wide: props.primary } : props.action ? { action: props.action } : null)
  const { title, fill = false, up = false } = props
  const { ref, scrolled, onScroll } = usePhoneScroll(props.keep, up)
  const tools = useRef<HTMLDivElement>(null)
  const [side, setSide] = useState(0)
  useLayoutEffect(() => setSide(tools.current ? tools.current.offsetWidth + HEAD_TOOLS_ROOM_PX : 0))
  useLayoutEffect(() => pageHead.set({ title, scrolled: fill || scrolled, fill, side }), [title, scrolled, fill, side])
  useLayoutEffect(() => () => pageHead.set(null), [])
  return (
    <div
      ref={props.rootRef}
      tabIndex={-1}
      onKeyDown={props.onKeyDown}
      className="relative flex min-h-0 flex-1 flex-col focus:outline-none"
    >
      {fill ? (
        <div className="flex min-h-0 flex-1 flex-col pt-(--head-h,0px) pb-(--tabs-h,0px)">
          {props.trailing && (
            <div ref={tools} className="absolute top-(--bar-top,0px) right-3 z-3 flex h-15 items-center gap-1">
              {props.trailing}
            </div>
          )}
          {props.children}
        </div>
      ) : (
        <div
          ref={ref}
          onScroll={onScroll}
          className={`${up ? PHONE_LIST_UP : PHONE_LIST} ${props.foot && props.sink ? "[--list-end:5.5rem]" : props.primary || props.action || props.foot ? "[--list-end:5rem]" : ""}`}
          data-phone-list={up ? "up" : props.sink ? "sink" : undefined}
        >
          <div className={`flex flex-col gap-1 ${up ? PHONE_LIST_UP_HEAD : ""}`}>
            <PhoneTitle trailing={props.trailing}>{title}</PhoneTitle>
            {props.note && <p className="m-0 font-sans text-meta text-muted-foreground">{props.note}</p>}
          </div>
          {props.sink ? <div className="mt-auto flex flex-col gap-5">{props.children}</div> : props.children}
        </div>
      )}
      {props.foot && <div className={PHONE_FOOT}>{props.foot}</div>}
    </div>
  )
}

export function HideKeyboardKey({ label }: { label: string }) {
  return (
    <button
      type="button"
      className={`${termKey("off")} hidden keyboard:block`}
      aria-label={label}
      onClick={() => (document.activeElement as HTMLElement | null)?.blur()}
    >
      <Icon name="keyboard-hide" size="lg" className="mx-auto" />
    </button>
  )
}

export interface PhoneTab {
  readonly id: string
  readonly label: string
  readonly caption?: string
  readonly name?: string
  readonly icon: IconName
  readonly active: boolean
  readonly count?: number
  readonly dot?: string
  readonly lead?: boolean
  readonly onClick: () => void
}
const TAB_BAR = `relative z-3 -mb-[env(safe-area-inset-bottom)] flex h-[calc(--spacing(14)+env(safe-area-inset-bottom))] flex-none items-center justify-around border-t-hairline border-border px-1 pb-[env(safe-area-inset-bottom)] keyboard:hidden ${BAR_GLASS}`
const afterPillPainted = (go: () => void) => requestAnimationFrame(() => requestAnimationFrame(go))

export function PhoneTabBar({
  label,
  tabs,
  beforePress,
  atOnce,
}: {
  label: string
  tabs: readonly PhoneTab[]
  beforePress?: (tab: PhoneTab) => void
  atOnce?: () => boolean
}) {
  const [pressed, setPressed] = useState<number | null>(null)
  const at = pressed ?? tabs.findIndex((tab) => tab.active)
  return (
    <nav aria-label={label} className={TAB_BAR} data-phone-tabs>
      {at >= 0 && (
        <span
          aria-hidden
          className="pointer-events-none absolute top-0 left-1 flex justify-center pt-2 transition-transform duration-280 ease-snap motion-reduce:transition-none"
          style={{ width: `calc((100% - 8px) / ${tabs.length})`, transform: `translateX(${at * 100}%)` }}
          data-tab-pill
        >
          <span key={at} className="h-7 w-13 rounded-full bg-secondary motion-reduce:animate-fade-in" />
        </span>
      )}
      {tabs.map((tab, i) => (
        <button
          key={tab.id}
          type="button"
          aria-label={tab.name ?? (tab.count || tab.dot ? `${tab.label}, ${tab.count || tab.dot}` : tab.label)}
          title={tab.label}
          aria-current={tab.active ? "page" : undefined}
          className={`relative flex h-full min-w-0 flex-1 cursor-pointer flex-col items-center border-none bg-transparent p-0 pt-2 font-sans ${EASE_COLORS} active:scale-94 motion-reduce:active:scale-none ${tab.active ? "text-foreground" : tab.lead ? "text-primary" : "text-muted-foreground"}`}
          data-tab={tab.id}
          onClick={(event) => {
            beforePress?.(tab)
            haptic()
            if (atOnce?.()) return tab.onClick()
            if (event.nativeEvent.isTrusted) playTabIcon(event.currentTarget.querySelector("svg"), tab.icon)
            setPressed(i)
            afterPillPainted(() => {
              setPressed(null)
              tab.onClick()
            })
          }}
        >
          <span className="grid h-7 place-items-center">
            <span className="relative grid">
              <Icon name={tab.icon} size="lg" />
              {tab.count ? (
                <CountBadge count={tab.count} onIcon />
              ) : (
                tab.dot && (
                  <span className="absolute top-0 left-[calc(100%+2px)] size-2 rounded-full bg-primary" data-tab-dot />
                )
              )}
            </span>
          </span>
          <span
            className={`max-w-full truncate px-0.5 text-[12px] leading-[15px] ${tab.active ? "font-semibold" : "font-medium"}`}
          >
            {tab.caption ?? tab.label}
          </span>
        </button>
      ))}
    </nav>
  )
}
