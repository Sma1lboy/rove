import { type Place, holdScroll, isPlace, trackScroll } from "../../lib/kept/scroll-hold.ts"
import { type PickedElement, pickInPage, reactOf, selectorOf } from "../browser-pick-page.ts"
import type { FrameMove } from "../browser-tabs.ts"
import type { DrawAsk } from "../draw/page.ts"
import { type MarkAsk, type MarkSaid, markInPage } from "../markup/mark-page.ts"
import { placesIn } from "../markup/mark-places.ts"
import { shotsOf } from "../markup/mark-shots.ts"

export type FromPage =
  | { readonly at: string; readonly how: string }
  | { readonly moved: string; readonly how: FrameMove; readonly place?: Place }
  | { readonly scrolled: Place }
  | { readonly picked: PickedElement | null }
  | { readonly marked: MarkSaid }

export interface ToDraw {
  readonly draw: DrawAsk
  readonly n: number
}

export type ToPage = ToDraw | { readonly hold: Place } | { readonly pick: boolean } | { readonly mark: MarkAsk }

type Navigated = Event & { readonly navigationType?: string | null }

function followHistory(history: History, follow: (how: FrameMove) => void): () => void {
  const undo = (["push", "replace"] as const).map((how) => {
    const name = `${how}State` as const
    const real = history[name]
    const told: History["pushState"] = (...args) => {
      real.apply(history, args)
      follow(how)
    }
    history[name] = told
    return () => {
      if (history[name] === told) history[name] = real
    }
  })
  return () => {
    for (const put of undo) put()
  }
}

export function runPageAgent(
  win: Window,
  tell: (said: FromPage) => void,
): { readonly hear: (asked: ToPage) => void; readonly stop: () => void } {
  const doc = win.document
  const track = trackScroll(doc, selectorOf)
  const here = () => `${win.location.pathname}${win.location.search}${win.location.hash}`
  const load = win.performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined
  let last = here()
  let marking: ((asked: MarkAsk) => void) | null = null
  let holding: Place | null = null
  let stopHold: (() => void) | null = null
  const place = () => holding ?? track.place()
  const find = (path: string) => {
    try {
      const el = path === "" ? doc.scrollingElement : doc.querySelector(path)
      if (el) track.note(path, el)
      return el
    } catch {
      return null
    }
  }
  const follow = (how: FrameMove) => {
    const now = here()
    if (now === last) return
    last = now
    tell({ moved: now, how, ...(win.innerHeight > 0 ? { place: place() } : {}) })
  }
  const onScroll = (e: Event) => {
    if (holding || win.innerHeight === 0) return
    track.scrolled(e.target)
    tell({ scrolled: track.place() })
  }
  const onEntry = (e: Navigated) =>
    follow(e.navigationType === "push" || e.navigationType === "traverse" ? e.navigationType : "replace")
  const onHash = () => follow("push")
  const onPop = () => follow("traverse")
  const entries = (win as Window & { readonly navigation?: EventTarget }).navigation
  if (entries) entries.addEventListener("currententrychange", onEntry)
  else {
    win.addEventListener("popstate", onPop)
    win.addEventListener("hashchange", onHash)
  }
  const unwrap = entries ? () => {} : followHistory(win.history, follow)
  const onTouch = () => stopHold?.()
  for (const touch of ["pointerdown", "keydown"]) win.addEventListener(touch, onTouch, true)
  doc.addEventListener("scroll", onScroll, { capture: true, passive: true })
  tell({ at: last, how: load?.type ?? "" })
  return {
    hear(asked) {
      if ("pick" in asked) {
        if (asked.pick) void pickInPage(win, selectorOf, reactOf).then((picked) => tell({ picked }))
        else (win as unknown as { __rovePick?: { cancel(): void } }).__rovePick?.cancel()
        return
      }
      if ("mark" in asked) {
        marking ??= markInPage(win, selectorOf, placesIn, shotsOf, (marked) => tell({ marked }))
        marking(asked.mark)
        return
      }
      if (!("hold" in asked) || !isPlace(asked.hold)) return
      holding = asked.hold
      tell({ scrolled: asked.hold })
      stopHold = holdScroll({
        touched: win,
        place: asked.hold,
        find,
        loading: () => doc.readyState !== "complete",
        onEnd: () => {
          holding = null
          stopHold = null
        },
      })
    },
    stop() {
      stopHold?.()
      marking?.({ stop: true })
      if (entries) entries.removeEventListener("currententrychange", onEntry)
      else {
        win.removeEventListener("popstate", onPop)
        win.removeEventListener("hashchange", onHash)
      }
      for (const touch of ["pointerdown", "keydown"]) win.removeEventListener(touch, onTouch, true)
      unwrap()
      doc.removeEventListener("scroll", onScroll, true)
    },
  }
}
