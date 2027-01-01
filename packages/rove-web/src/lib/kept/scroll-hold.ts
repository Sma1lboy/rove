import { type RefObject, type UIEvent, useLayoutEffect, useRef } from "react"

export type Place = Readonly<Record<string, readonly [number, number]>>

const TICK_MS = 50
const HIDDEN_TICK_MS = 250
const SETTLED_MS = 500
const GIVE_UP_MS = 10_000
const AT_MOST_MS = 30_000
const TOUCHES = ["wheel", "touchstart", "pointerdown", "keydown"] as const

const MAX_SPOTS = 5
const MAX_PATH = 300

export function isPlace(value: unknown): value is Place {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false
  const spots = Object.entries(value)
  return (
    spots.length <= MAX_SPOTS &&
    spots.every(
      ([path, at]) =>
        path.length <= MAX_PATH && Array.isArray(at) && at.length === 2 && at.every((n) => Number.isFinite(n)),
    )
  )
}

interface Hold {
  readonly touched: EventTarget
  readonly place: Place
  readonly find: (path: string) => Element | null
  readonly loading?: () => boolean
  readonly onEnd: () => void
}

export function holdScroll({ touched, place, find, loading, onEnd }: Hold): () => void {
  const put = new Map<
    string,
    { readonly el: Element; readonly asked: number; readonly top: number; readonly height: number }
  >()
  let quietFrom = performance.now()
  let shownFrom = quietFrom
  let timer: ReturnType<typeof setTimeout> | undefined
  let over = false
  const stop = () => {
    if (over) return
    over = true
    clearTimeout(timer)
    for (const touch of TOUCHES) touched.removeEventListener(touch, stop, true)
    onEnd()
  }
  const tick = () => {
    let reached = true
    let hidden = false
    for (const [path, [top, left]] of Object.entries(place)) {
      const el = find(path)
      if (!el) {
        reached = false
        continue
      }
      if (el.clientHeight === 0) {
        hidden = true
        continue
      }
      const was = put.get(path)
      if (was?.el !== el || was.asked !== top || was.top !== el.scrollTop || was.height !== el.scrollHeight) {
        el.scrollTo({ top, left, behavior: "instant" })
        put.set(path, { el, asked: top, top: el.scrollTop, height: el.scrollHeight })
        quietFrom = performance.now()
      }
      if (Math.abs(el.scrollTop - top) > 1) reached = false
    }
    if (hidden) quietFrom = shownFrom = performance.now()
    const quiet = performance.now() - quietFrom
    if (performance.now() - shownFrom >= AT_MOST_MS) return stop()
    if (quiet >= GIVE_UP_MS || (quiet >= SETTLED_MS && reached && !loading?.())) return stop()
    timer = setTimeout(tick, hidden ? HIDDEN_TICK_MS : TICK_MS)
  }
  for (const touch of TOUCHES) touched.addEventListener(touch, stop, { capture: true, passive: true })
  tick()
  return stop
}

export function useKeptScroll(
  box: RefObject<HTMLElement | null>,
  key: string,
  ready: boolean,
  read: (key: string) => number,
  save: (key: string, top: number) => void,
): (e: UIEvent<HTMLElement>) => void {
  const stop = useRef<(() => void) | null>(null)
  const memory = useRef(read)
  memory.current = read
  const keep = useRef(save)
  keep.current = save
  const seen = useRef(0)
  useLayoutEffect(() => {
    const el = box.current
    if (!ready || !el) return
    seen.current = el.scrollTop
    const unreported = () => {
      if (!stop.current && el.clientHeight > 0 && el.scrollTop !== seen.current) keep.current(key, el.scrollTop)
    }
    addEventListener("pagehide", unreported, true)
    return () => removeEventListener("pagehide", unreported, true)
  }, [box, key, ready])
  useLayoutEffect(() => {
    const el = box.current
    const top = ready ? memory.current(key) : 0
    if (!el || top <= 0) return
    stop.current = holdScroll({
      touched: el.parentElement ?? el,
      place: { "": [top, 0] },
      find: () => box.current,
      onEnd: () => {
        stop.current = null
        seen.current = el.scrollTop
      },
    })
    return () => stop.current?.()
  }, [box, key, ready])
  return (e) => {
    seen.current = e.currentTarget.scrollTop
    if (ready && !stop.current && e.currentTarget.clientHeight > 0) save(key, e.currentTarget.scrollTop)
  }
}

export function trackScroll(doc: Document, pathOf: (el: Element) => string) {
  const boxes = new Map<string, Element>()
  const paths = new WeakMap<Element, string | null>()
  const note = (path: string, el: Element) => {
    boxes.delete(path)
    boxes.set(path, el)
    for (const key of boxes.keys()) if (boxes.size > MAX_SPOTS && key !== "") boxes.delete(key)
  }
  const pathFor = (el: Element): string | null => {
    if (el === doc.scrollingElement) return ""
    const { innerWidth = 0, innerHeight = 0 } = doc.defaultView ?? {}
    if (el.clientWidth * el.clientHeight * 4 < innerWidth * innerHeight) return null
    const path = pathOf(el)
    return path.length > MAX_PATH ? null : path
  }
  return {
    note,
    scrolled(target: EventTarget | null) {
      const el = target === doc ? doc.scrollingElement : (target as Element | null)
      if (!el) return
      const path = paths.has(el) ? paths.get(el) : pathFor(el)
      paths.set(el, path ?? null)
      if (path !== null && path !== undefined) note(path, el)
    },
    place(): Place {
      const live = [...boxes].filter(([, el]) => el.isConnected)
      return Object.fromEntries(live.map(([path, el]) => [path, [Math.round(el.scrollTop), Math.round(el.scrollLeft)]]))
    },
  }
}
