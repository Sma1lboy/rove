import { PHONE_LIST, type PhoneAction, PhoneTitle } from "@sma1lboy/rove-ui/phone.tsx"
import { type ReactNode, type Ref, useLayoutEffect, useRef, useState } from "react"
import { createStore, useStore } from "../store.ts"
import { GLASS_HOVER_IN, PRESS, SQUARE_BAR, glass } from "./glass.ts"
import { haptic } from "./haptic.ts"
import { EASE_COLORS } from "./motion.tsx"
import { CountBadge, PlusGlyph } from "./nav-button.tsx"
import { ICON_BUTTON_DOT } from "./panel.ts"
export type { PhoneAction }
import { termKey } from "./shell.ts"

export {
  PHONE_LIST,
  PHONE_ROW,
  PhoneActions,
  PhoneBar,
  PhoneFact,
  PhoneGroup,
  PhoneTitle,
} from "@sma1lboy/rove-ui/phone.tsx"
import { Icon, type IconName } from "./icon.tsx"

export interface PhoneBarSpec {
  readonly wide?: { label: string; note?: string; onClick: () => void }
  readonly action?: PhoneAction
}

const barSpec = createStore<PhoneBarSpec | null>(null)

export function usePhoneBar(spec: PhoneBarSpec | null): void {
  useLayoutEffect(() => barSpec.set(spec))
  useLayoutEffect(() => () => barSpec.set(null), [])
}

const SINK = "duration-180 ease-snap motion-reduce:transition-none"
const BAR_LIFT = "pb-[max(8px,calc(12px_-_env(safe-area-inset-bottom)))]"
const FADE_OUT_MS = 80
const FADE_IN_MS = 120
const contentKey = (spec: PhoneBarSpec): string =>
  spec.wide ? `w${spec.wide.label}\0${spec.wide.note ?? ""}` : `a${spec.action?.label}\0${spec.action?.tone ?? ""}`

function BarContent({ spec }: { spec: PhoneBarSpec }) {
  if (spec.wide)
    return (
      <span className="flex h-full min-w-0 items-center gap-1.5 px-3 font-mono">
        <span className="flex flex-none text-primary">
          <PlusGlyph />
        </span>
        <span className="min-w-0 truncate text-body text-foreground lowercase">{spec.wide.label}</span>
        {spec.wide.note && (
          <span className="ml-auto flex-none text-[11px] tracking-[0.04em] text-muted-foreground uppercase">
            {spec.wide.note}
          </span>
        )}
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
      className={`pointer-events-none absolute inset-x-0 bottom-0 z-2 col-1 row-1 flex items-end gap-2 px-3 ${BAR_LIFT} transition-[translate,opacity] ${SINK} ${want ? "" : "translate-y-4 opacity-0"}`}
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

export { PhoneListRow } from "@sma1lboy/rove-ui/phone.tsx"

const keptScroll = new Map<string, number>()

export function PhonePage(props: {
  title: string
  note?: ReactNode
  primary?: { label: string; onClick: () => void }
  action?: PhoneAction
  rootRef?: Ref<HTMLDivElement>
  keep?: string
  children: ReactNode
}) {
  usePhoneBar(props.primary ? { wide: props.primary } : props.action ? { action: props.action } : null)
  const list = useRef<HTMLDivElement>(null)
  const { keep } = props
  useLayoutEffect(() => {
    if (keep && list.current) list.current.scrollTop = keptScroll.get(keep) ?? 0
  }, [keep])
  return (
    <div ref={props.rootRef} tabIndex={-1} className="relative flex min-h-0 flex-1 flex-col focus:outline-none">
      <div
        ref={list}
        onScroll={keep ? (e) => keptScroll.set(keep, e.currentTarget.scrollTop) : undefined}
        className={`${PHONE_LIST} ${props.primary || props.action ? "pb-20" : ""}`}
      >
        <div className="flex flex-col gap-1">
          <PhoneTitle>{props.title}</PhoneTitle>
          {props.note && <p className="m-0 font-sans text-meta text-muted-foreground">{props.note}</p>}
        </div>
        {props.children}
      </div>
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
  readonly icon: IconName
  readonly active: boolean
  readonly count?: number
  readonly dot?: boolean
  readonly lead?: boolean
  readonly onClick: () => void
}
export const PHONE_TAB_STRIP = "flex h-13.75 flex-none items-center justify-around px-3"
const afterPillPainted = (go: () => void) => requestAnimationFrame(() => requestAnimationFrame(go))

export function PhoneTabBar({ label, tabs }: { label: string; tabs: readonly PhoneTab[] }) {
  const [pressed, setPressed] = useState<number | null>(null)
  const at = pressed ?? tabs.findIndex((tab) => tab.active)
  return (
    <nav aria-label={label} className={`${PHONE_TAB_STRIP} relative keyboard:hidden`} data-phone-tabs>
      {at >= 0 && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 left-3 grid place-items-center transition-transform duration-280 ease-snap motion-reduce:transition-none"
          style={{ width: `calc((100% - 24px) / ${tabs.length})`, transform: `translateX(${at * 100}%)` }}
          data-tab-pill
        >
          <span key={at} className="h-11 w-15 rounded-full bg-secondary motion-reduce:animate-fade-in" />
        </span>
      )}
      {tabs.map((tab, i) => (
        <button
          key={tab.id}
          type="button"
          aria-label={tab.label}
          title={tab.label}
          aria-current={tab.active ? "page" : undefined}
          className={`relative grid h-11 w-15 cursor-pointer place-items-center rounded-full ${EASE_COLORS} active:scale-92 motion-reduce:active:scale-none ${tab.active ? "text-foreground" : tab.lead ? "text-primary" : "text-muted-foreground"}`}
          data-tab={tab.id}
          onClick={() => {
            haptic()
            setPressed(i)
            afterPillPainted(() => {
              setPressed(null)
              tab.onClick()
            })
          }}
        >
          <Icon name={tab.icon} size="lg" />
          {tab.count ? <CountBadge count={tab.count} /> : tab.dot && <span className={ICON_BUTTON_DOT} />}
        </button>
      ))}
    </nav>
  )
}
