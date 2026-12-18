import { PHONE_LIST, type PhoneAction, PhoneTitle } from "@sma1lboy/rove-ui/phone.tsx"
import { type ReactNode, type Ref, useLayoutEffect, useRef, useState } from "react"
import { createStore, useStore } from "../store.ts"
import { GLASS_HOVER_IN, PRESS, SQUARE_BAR, glass } from "./glass.ts"
import { haptic } from "./haptic.ts"
import { PlusGlyph } from "./nav-button.tsx"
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
import { Icon } from "./icon.tsx"

export interface PhoneBarSpec {
  readonly capsule?: ReactNode
  readonly wide?: { label: string; note?: string; onClick: () => void }
  readonly action?: PhoneAction
}

type BarSlot = "list" | "page"
const barSlots = createStore<Readonly<Record<BarSlot, PhoneBarSpec | null>>>({ list: null, page: null })

export function usePhoneBar(slot: BarSlot, spec: PhoneBarSpec | null): void {
  useLayoutEffect(() => barSlots.set({ ...barSlots.get(), [slot]: spec }))
  useLayoutEffect(() => () => barSlots.set({ ...barSlots.get(), [slot]: null }), [slot])
}

const SINK = "duration-180 ease-snap motion-reduce:transition-none"
const BAR_LIFT = "pb-[max(8px,calc(12px_-_env(safe-area-inset-bottom)))]"
const BLOB_LIFT = "bottom-[max(8px,calc(12px_-_env(safe-area-inset-bottom)))]"
const FADE_OUT_MS = 80
const MELT_MS = 300
const FADE_IN_MS = 120
const LAP_PX = 14
const GOO_BLUR = 6
const BLOB = "rounded-lg"
const contentKey = (spec: PhoneBarSpec): string =>
  `${spec.capsule ? "c" : ""}${spec.wide ? `w${spec.wide.label}\0${spec.wide.note ?? ""}` : `a${spec.action?.label}\0${spec.action?.tone ?? ""}`}`

interface Span {
  left: number
  width: number
}
interface BarFrame {
  capsule: Span | null
  main: Span
}
const gapCentre = (f: BarFrame): number | null =>
  f.capsule ? (f.capsule.left + f.capsule.width + f.main.left) / 2 : null

export const barBlobs = (f: BarFrame, seam: number): [Span, Span] =>
  f.capsule
    ? [f.capsule, f.main]
    : [
        { left: f.main.left, width: seam + LAP_PX - f.main.left },
        { left: seam - LAP_PX, width: f.main.left + f.main.width - seam + LAP_PX },
      ]

const span = (el: HTMLElement): Span => ({ left: el.offsetLeft, width: el.offsetWidth })
const frameOf = (capsule: HTMLElement | null, main: HTMLElement): BarFrame => ({
  capsule: capsule && span(capsule),
  main: span(main),
})
const contentsOf = (capsule: HTMLElement | null, content: HTMLElement | null): Element[] =>
  [content, ...(capsule?.firstElementChild?.children ?? [])].filter((el) => !!el)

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

export function PhoneBarHost({ show }: { show: BarSlot | null }) {
  const slots = useStore(barSlots)
  const bar = useRef<HTMLDivElement>(null)
  const [slot, setSlot] = useState(show)
  useLayoutEffect(() => {
    if (show === slot) return
    let live = true
    const panel = show && barSlots.get()[show] ? bar.current?.parentElement?.querySelector(":scope > main") : null
    const landed = (panel?.getAnimations() ?? []).map((a) => a.finished)
    Promise.allSettled(landed).then(() => live && setSlot(show))
    return () => {
      live = false
    }
  }, [show, slot])

  const want = slot ? slots[slot] : null
  const wantKey = want ? contentKey(want) : null
  const [key, setKey] = useState(wantKey)
  const keep = useRef<PhoneBarSpec | null>(null)
  const next = useRef<PhoneBarSpec | null>(null)
  if (want) next.current = want
  if (want && wantKey === key) keep.current = want
  const drawn = keep.current
  const capsule = useRef<HTMLDivElement>(null)
  const main = useRef<HTMLButtonElement>(null)
  const content = useRef<HTMLSpanElement>(null)
  const goo = useRef<HTMLSpanElement>(null)
  const blur = useRef<HTMLSpanElement>(null)
  const busy = useRef(false)
  const [from, setFrom] = useState<BarFrame | null>(null)
  const melted = useRef(false)

  useLayoutEffect(() => {
    if (!want || wantKey === key || busy.current) return
    const swap = () => {
      keep.current = next.current
      setKey(next.current ? contentKey(next.current) : null)
    }
    const up = bar.current && Number(getComputedStyle(bar.current).opacity) > 0.5
    if (!up || matchMedia("(prefers-reduced-motion: reduce)").matches) return swap()
    busy.current = true
    const fades = contentsOf(capsule.current, content.current).map(
      (el) => el.animate({ opacity: [1, 0] }, { duration: FADE_OUT_MS, fill: "forwards" }).finished,
    )
    Promise.allSettled(fades).then(() => {
      if (main.current) setFrom(frameOf(capsule.current, main.current))
      else busy.current = false
      swap()
    })
  })
  useLayoutEffect(() => {
    if (!from) {
      if (melted.current)
        for (const el of contentsOf(capsule.current, content.current))
          el.animate({ opacity: [0, 1] }, { duration: FADE_IN_MS, easing: "ease-out" })
      melted.current = false
      return
    }
    if (!main.current) {
      busy.current = false
      setFrom(null)
      return
    }
    melted.current = true
    const to = frameOf(capsule.current, main.current)
    const seam = gapCentre(from) ?? gapCentre(to) ?? to.main.left + to.main.width / 2
    const a = barBlobs(from, seam)
    const b = barBlobs(to, seam)
    const still = a.every((s, i) => s.left === b[i].left && s.width === b[i].width)
    const left = Math.min(a[0].left, b[0].left)
    const right = Math.max(a[1].left + a[1].width, b[1].left + b[1].width)
    blur.current?.style.setProperty("left", `${left}px`)
    blur.current?.style.setProperty("width", `${right - left}px`)
    const moves = Array.from(goo.current?.children ?? [], (el, i) => {
      const blob = el as HTMLElement
      blob.style.left = `${b[i].left}px`
      blob.style.width = `${b[i].width}px`
      return blob.animate(
        [
          { transform: `translateX(${a[i].left - b[i].left}px) scaleX(${a[i].width / b[i].width})` },
          { transform: "none" },
        ],
        { duration: still ? 0 : MELT_MS, easing: "cubic-bezier(0.45, 0, 0.3, 1)" },
      ).finished
    })
    Promise.allSettled(moves).then(() => {
      busy.current = false
      setFrom(null)
    })
  }, [from])

  if (!drawn) return null
  const accent = drawn.action?.tone === "accent"
  const onPress = drawn.wide?.onClick ?? drawn.action?.onClick
  const piece = from ? "invisible" : ""
  return (
    <div
      className={`pointer-events-none absolute inset-x-0 bottom-0 z-2 col-1 row-1 flex items-end gap-2 px-3 ${BAR_LIFT} transition-[translate,opacity] ${SINK} ${want ? "" : "translate-y-4 opacity-0"}`}
      ref={bar}
      inert={!want}
      data-bottom-bar
    >
      {from && (
        <span aria-hidden="true" className="absolute inset-0" data-bar-melt>
          <span
            ref={blur}
            className={`absolute ${BLOB_LIFT} h-13 backdrop-blur-md backdrop-saturate-150 opaque:hidden ${SQUARE_BAR}`}
          />
          <span
            ref={goo}
            className={`absolute inset-0 [filter:url(#phone-bar-goo)] ${accent ? "" : "opacity-60 opaque:opacity-100"}`}
          >
            <span className={`absolute ${BLOB_LIFT} h-13 origin-left bg-secondary ${BLOB}`} />
            <span
              className={`absolute ${BLOB_LIFT} h-13 origin-left ${BLOB} ${accent ? "bg-primary" : "bg-secondary"}`}
            />
          </span>
          <svg className="absolute size-0" role="presentation">
            <filter id="phone-bar-goo" x="-10%" y="-50%" width="120%" height="200%" colorInterpolationFilters="sRGB">
              <feGaussianBlur in="SourceGraphic" stdDeviation={GOO_BLUR} />
              <feColorMatrix values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 20 -9.5" result="shape" />
              <feMorphology in="shape" operator="erode" radius="1" result="inner" />
              <feFlood floodColor="var(--ink)" floodOpacity="0.12" />
              <feComposite in2="shape" operator="in" />
              <feComposite in2="inner" operator="out" result="rim" />
              <feGaussianBlur in="shape" stdDeviation="4" />
              <feOffset dy="2" />
              <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0.4 0" />
              <feComposite in2="shape" operator="out" result="shadow" />
              <feMerge>
                <feMergeNode in="shadow" />
                <feMergeNode in="shape" />
                <feMergeNode in="rim" />
              </feMerge>
            </filter>
          </svg>
        </span>
      )}
      {drawn.capsule && (
        <div key={key} ref={capsule} className={`flex-none ${piece}`}>
          {drawn.capsule}
        </div>
      )}
      <button
        ref={main}
        type="button"
        disabled={drawn.action?.disabled}
        className={`group/glass pointer-events-auto relative h-13 min-w-0 flex-1 cursor-pointer disabled:opacity-50 ${PRESS} ${piece}`}
        data-new-task-bar={drawn.wide ? "" : undefined}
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

export function PhonePage(props: {
  title: string
  note?: ReactNode
  primary?: { label: string; onClick: () => void }
  action?: PhoneAction
  rootRef?: Ref<HTMLDivElement>
  children: ReactNode
}) {
  usePhoneBar("page", props.primary ? { wide: props.primary } : props.action ? { action: props.action } : null)
  return (
    <div ref={props.rootRef} tabIndex={-1} className="relative flex min-h-0 flex-1 flex-col focus:outline-none">
      <div className={`${PHONE_LIST} ${props.primary || props.action ? "pb-20" : ""}`}>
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
