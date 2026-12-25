import { type Place, isPlace } from "../../lib/kept/scroll-hold.ts"
import type { PickRect, PickedElement } from "../browser-pick-page.ts"
import type { FrameMove } from "../browser-tabs.ts"
import { places } from "../tab-places.ts"

const REPLACED_MS = 500
const MAX_ADDRESS = 8192

const whole = (url: string): string => (URL.canParse(url) ? new URL(url).href : url)

export function tabUrlOf(path: unknown, tabUrl: string): string | null {
  if (typeof path !== "string" || !path.startsWith("/") || path.length > MAX_ADDRESS) return null
  return whole(`${new URL(tabUrl).origin}${path.replace(/^\/__port\/[^/?#]+(?=[/?#]|$)/, "").replace(/^(?!\/)/, "/")}`)
}

const short = (value: unknown, max: number): string => (typeof value === "string" ? value.slice(0, max) : "")

export function pickedOf(raw: unknown, viewport: { width: number; height: number }): PickedElement | null {
  if (!raw || typeof raw !== "object") return null
  const said = raw as Partial<Record<keyof PickedElement, unknown>>
  const box = (said.rect ?? {}) as Partial<Record<keyof PickRect, unknown>>
  const within = (n: unknown, max: number) => Math.min(max, Math.max(0, Number.isFinite(n) ? Number(n) : 0))
  const [x, y] = [within(box.x, viewport.width), within(box.y, viewport.height)]
  const attrs = Object.entries(said.attrs && typeof said.attrs === "object" ? said.attrs : {}).slice(0, 8)
  const [component, source] = [short(said.component, 200), short(said.source, 400)]
  return {
    url: short(said.url, 2000),
    selector: short(said.selector, 1000),
    tag: short(said.tag, 60),
    attrs: Object.fromEntries(attrs.map(([name, value]) => [name.slice(0, 40), short(value, 121)])),
    text: short(said.text, 201),
    rect: { x, y, width: within(box.width, viewport.width - x), height: within(box.height, viewport.height - y) },
    viewport,
    ...(component ? { component } : {}),
    ...(source ? { source } : {}),
  }
}

export function keepPage(
  tabUrl: string,
  prefix: string,
  onMove: (from: string, url: string, how: FrameMove) => void,
): {
  readonly hear: (said: unknown, visible: boolean, hold: (place: Place) => void) => void
  readonly flush: () => void
} {
  let first = true
  let here = whole(tabUrl)
  let told = tabUrl
  let replaced: ReturnType<typeof setTimeout> | undefined
  const tell = (how: FrameMove) => {
    clearTimeout(replaced)
    replaced = undefined
    onMove(told, here, how)
    told = here
  }
  const flush = () => {
    if (replaced !== undefined) tell("replace")
  }
  const moved = (url: string, how: FrameMove) => {
    if (how !== "replace") flush()
    here = url
    clearTimeout(replaced)
    if (how === "replace") replaced = setTimeout(flush, REPLACED_MS)
    else tell(how)
  }
  const arrived = (url: string, how: unknown, hold: (place: Place) => void) => {
    const mine = first
    first = false
    if (url !== here) moved(url, mine ? "replace" : how === "back_forward" ? "traverse" : "push")
    if (!mine && how === "navigate") places.delete(prefix + here)
    const place = places.get(prefix + here)
    if (place) hold(place)
  }
  const went = (url: string, said: { readonly how?: unknown; readonly place?: unknown }) => {
    if (url === here) return
    const how = said.how === "push" || said.how === "traverse" ? said.how : "replace"
    const kept = places.get(prefix + here)
    if (how === "replace") places.delete(prefix + here)
    moved(url, how)
    const place = isPlace(said.place) ? said.place : kept
    if (place) places.set(prefix + here, place)
  }
  return {
    flush,
    hear(raw, visible, hold) {
      if (!raw || typeof raw !== "object") return
      const said = raw as Readonly<Record<string, unknown>>
      const at = tabUrlOf(said.at, tabUrl)
      const next = tabUrlOf(said.moved, tabUrl)
      if (at !== null) arrived(at, said.how, hold)
      else if (next !== null) went(next, visible ? said : { how: said.how })
      else if (visible && isPlace(said.scrolled)) places.set(prefix + here, said.scrolled)
    },
  }
}
