import { type RefObject, useLayoutEffect, useRef } from "react"
import { type Place, holdScroll, trackScroll } from "../lib/kept/scroll-hold.ts"
import { selectorOf } from "./browser-pick-page.ts"
import { type BrowserTab, type FrameMove, browserUrl } from "./browser-tabs.ts"
import { buildProxyFrameUrl } from "./local-proxy-client.ts"
import { places, tabPrefix } from "./tab-places.ts"

const LOOK_MS = 50
const REPLACED_MS = 500
const PROXY_BASE = /^\/__port\/[^/]+\//

const whole = (url: string): string => (URL.canParse(url) ? new URL(url).href : url)

export function proxiedUrl(at: Pick<Location, "pathname" | "search" | "hash">, shim: boolean, tabUrl: string) {
  const path = /^\/__port\/[^/]+(\/.*)?$/.exec(at.pathname)
  if (!path && !shim) return null
  return `${new URL(tabUrl).origin}${path ? (path[1] ?? "/") : at.pathname}${at.search}${at.hash}`
}

function readable(frame: HTMLIFrameElement, tabUrl: string): { win: Window; doc: Document; url: string } | null {
  try {
    const win = frame.contentWindow
    const doc = win?.document
    if (!win || !doc?.documentElement) return null
    const url = proxiedUrl(win.location, "__rovePortProxy" in win, tabUrl)
    return url === null ? null : { win, doc, url }
  } catch {
    return null
  }
}

type Navigated = Event & { readonly navigationType?: string | null }

function watchFrame(
  frame: HTMLIFrameElement,
  tabUrl: string,
  prefix: string,
  onMove: (from: string, url: string, how: FrameMove) => void,
): () => void {
  let old = frame.contentDocument
  let doc: Document | null = null
  let first = true
  let here = whole(tabUrl)
  let told = tabUrl
  let looking: ReturnType<typeof setInterval> | undefined
  let letGo = () => {}
  let replaced: ReturnType<typeof setTimeout> | undefined
  const tell = (how: FrameMove) => {
    clearTimeout(replaced)
    replaced = undefined
    onMove(told, here, how)
    told = here
  }
  const tellReplaced = () => {
    if (replaced !== undefined) tell("replace")
  }
  const moved = (url: string, how: FrameMove) => {
    if (how !== "replace") tellReplaced()
    here = url
    clearTimeout(replaced)
    if (how === "replace") replaced = setTimeout(tellReplaced, REPLACED_MS)
    else tell(how)
  }

  const adopt = () => {
    const next = readable(frame, tabUrl)
    if (!next || next.doc === doc || next.doc === old) return
    clearInterval(looking)
    const { win } = next
    doc = next.doc
    const track = trackScroll(doc, selectorOf)
    const how = (win.performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined)?.type
    const mine = first
    first = false
    let stopHold: (() => void) | null = null
    let holding: Place | null = null
    const find = (path: string) => {
      try {
        const el = path === "" ? next.doc.scrollingElement : next.doc.querySelector(path)
        if (el) track.note(path, el)
        return el
      } catch {
        return null
      }
    }
    const save = () => places.set(prefix + here, holding ?? track.place())
    const follow = (type: FrameMove) => {
      const now = readable(frame, tabUrl)
      if (!now || now.doc !== doc || now.url === here) return
      const kept = places.get(prefix + here)
      if (type === "replace") places.delete(prefix + here)
      moved(now.url, type)
      if (frame.clientHeight > 0) save()
      else if (kept) places.set(prefix + here, kept)
    }
    const onScroll = (e: Event) => {
      if (holding || frame.clientHeight === 0) return
      track.scrolled(e.target)
      save()
    }
    const onEntry = (e: Navigated) =>
      follow(e.navigationType === "push" || e.navigationType === "traverse" ? e.navigationType : "replace")
    const onHash = () => follow("push")
    const onLeave = () => {
      letGo()
      old = doc
      doc = null
      look()
    }
    const entries = (win as Window & { readonly navigation?: EventTarget }).navigation
    if (entries) entries.addEventListener("currententrychange", onEntry)
    else win.addEventListener("hashchange", onHash)
    doc.addEventListener("scroll", onScroll, { capture: true, passive: true })
    win.addEventListener("pagehide", onLeave)
    letGo = () => {
      stopHold?.()
      if (entries) entries.removeEventListener("currententrychange", onEntry)
      else win.removeEventListener("hashchange", onHash)
      next.doc.removeEventListener("scroll", onScroll, true)
      win.removeEventListener("pagehide", onLeave)
      letGo = () => {}
    }

    if (next.url !== here) moved(next.url, mine ? "replace" : how === "back_forward" ? "traverse" : "push")
    if (!mine && how === "navigate") places.delete(prefix + here)
    const place = places.get(prefix + here)
    if (!place) return
    holding = place
    stopHold = holdScroll({
      touched: win,
      place,
      find,
      loading: () => next.doc.readyState !== "complete",
      onEnd: () => {
        holding = null
        stopHold = null
      },
    })
  }
  const look = () => {
    clearInterval(looking)
    looking = setInterval(adopt, LOOK_MS)
  }
  const onLoad = () => {
    adopt()
    clearInterval(looking)
  }
  look()
  frame.addEventListener("load", onLoad)
  window.addEventListener("pagehide", tellReplaced)
  return () => {
    clearInterval(looking)
    letGo()
    tellReplaced()
    frame.removeEventListener("load", onLoad)
    window.removeEventListener("pagehide", tellReplaced)
  }
}

const sansHash = (src: string): string => src.replace(/#.*$/, "")

export function useFramePlace(opts: {
  readonly taskId: string
  readonly tab: BrowserTab
  readonly frame: RefObject<HTMLIFrameElement | null>
  readonly src: string
  readonly proxied: boolean
  readonly reloads: number
  readonly onMove: (from: string, url: string, how: FrameMove) => void
}): { readonly src: string; readonly n: number } {
  const { taskId, tab, frame, src, proxied, reloads } = opts
  const url = browserUrl(tab)
  const prefix = tabPrefix(taskId, tab.id)
  const latest = useRef(opts)
  latest.current = opts
  const pin = useRef({ want: src, src, n: 0, reloads, roamed: false })
  const was = pin.current
  if (src !== was.want || reloads !== was.reloads) {
    const anew = was.roamed || sansHash(src) === sansHash(was.want)
    pin.current = { want: src, src, n: anew ? was.n + 1 : was.n, reloads, roamed: false }
  }
  const { n, src: loaded } = pin.current

  const last = useRef({ url, urls: tab.urls })
  useLayoutEffect(() => {
    const before = last.current
    last.current = { url, urls: tab.urls }
    if (before.url !== url && before.urls !== tab.urls) places.delete(prefix + whole(url))
  }, [url, tab.urls, prefix])

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new src, n or reload is a new load to watch.
  useLayoutEffect(() => {
    const el = frame.current
    if (!el || !proxied || !loaded) return
    return watchFrame(el, browserUrl(latest.current.tab), prefix, (from, next, how) => {
      const basePath = PROXY_BASE.exec(loaded)?.[0]
      if (!basePath || pin.current.src !== loaded || pin.current.n !== n || last.current.url !== from) return
      pin.current = { ...pin.current, want: buildProxyFrameUrl({ basePath }, next), roamed: true }
      last.current = { url: next, urls: tab.urls }
      latest.current.onMove(from, next, how)
    })
  }, [frame, proxied, loaded, n, reloads, prefix])

  return { src: loaded, n }
}
