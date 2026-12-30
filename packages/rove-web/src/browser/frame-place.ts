import { type RefObject, useEffect, useLayoutEffect, useRef } from "react"
import { type BrowserTab, type FrameMove, browserUrl } from "./browser-tabs.ts"
import { OUTER_PAGE, buildProxyFrameUrl } from "./local-proxy-client.ts"
import { type FrameLink, type PreviewWatch, linkFrame } from "./preview/frame-link.ts"
import type { OnLeave } from "./preview/page-keeper.ts"
import { places, tabPrefix } from "./tab-places.ts"

const LOADED_BASE = /^(?:https?:\/\/[^/]+|\/__port\/[^/]+)/

const baseOf = (src: string): string => LOADED_BASE.exec(src)?.[0] ?? ""

const whole = (url: string): string => (URL.canParse(url) ? new URL(url).href : url)

const sansHash = (src: string): string => src.replace(/#.*$/, "")

export function useFramePlace(opts: {
  readonly taskId: string
  readonly tab: BrowserTab
  readonly frame: RefObject<HTMLIFrameElement | null>
  readonly src: string
  readonly proxied: boolean
  readonly preview: PreviewWatch | null
  readonly reloads: number
  readonly onMove: (from: string, url: string, how: FrameMove) => void
  readonly onLeave: OnLeave
}): { readonly src: string; readonly n: number } {
  const { taskId, tab, frame, src, proxied, reloads } = opts
  const url = browserUrl(tab)
  const prefix = tabPrefix(taskId, tab.id)
  const latest = useRef(opts)
  latest.current = opts
  const pin = useRef({ want: src, src, n: 0, reloads, roamed: false, proxied })
  const was = pin.current
  if (src !== was.want || reloads !== was.reloads) {
    const leavesPreview = (was.proxied || proxied) && baseOf(src) !== baseOf(was.want)
    const anew = was.roamed || leavesPreview || sansHash(src) === sansHash(was.want)
    pin.current = { want: src, src, n: anew ? was.n + 1 : was.n, reloads, roamed: false, proxied }
  }
  const { n, src: loaded } = pin.current

  const link = useRef<FrameLink | null>(null)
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
    const shows = (from: string) => pin.current.src === loaded && pin.current.n === n && last.current.url === from
    const onMove = (from: string, next: string, how: FrameMove) => {
      const basePath = baseOf(loaded)
      if (!basePath || !shows(from)) return
      pin.current = {
        ...pin.current,
        want: buildProxyFrameUrl(
          { basePath, outer: loaded.startsWith(basePath + OUTER_PAGE) ? basePath : undefined },
          next,
        ),
        roamed: true,
      }
      last.current = { url: next, urls: tab.urls }
      latest.current.onMove(from, next, how)
    }
    const { preview } = latest.current
    const made = linkFrame(el, browserUrl(latest.current.tab), prefix, preview, onMove, (from, leaving) => {
      if (shows(from)) latest.current.onLeave(from, leaving)
    })
    link.current = made
    return () => {
      link.current = null
      made.stop()
    }
  }, [frame, proxied, loaded, n, reloads, prefix])

  const ticket = opts.preview?.own?.ticket
  useEffect(() => {
    if (ticket) link.current?.renewed(ticket)
  }, [ticket])

  return { src: loaded, n }
}
