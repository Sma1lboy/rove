import type { CardKind } from "@sma1lboy/rove-core/cards/cards.ts"
import { siteOf } from "@sma1lboy/rove-core/lib/pure/preview/lan-address.ts"
import {
  Children,
  type MouseEvent,
  type ReactNode,
  type Ref,
  createContext,
  useContext,
  useSyncExternalStore,
} from "react"
import { localAddress } from "../../browser/browser-url.ts"
import type { OpenPath } from "../../editor/rich/links.ts"
import { openActiveBrowser } from "../../panels/panel-state.ts"
import { isNarrow } from "../../shell/layout.ts"
import * as s from "../../ui/chat/transcript.ts"
import { SEARCH_MARK } from "../../ui/shell/search.ts"
import type { Part } from "./pieces.ts"

export type CardRenderer = (kind: CardKind, body: string, open: boolean) => ReactNode

export function markText(text: string, needle: string): ReactNode {
  const n = needle.trim().toLowerCase()
  if (!n) return text
  const lower = text.toLowerCase()
  const parts: ReactNode[] = []
  let from = 0
  for (let at = lower.indexOf(n); at >= 0; at = lower.indexOf(n, from)) {
    if (at > from) parts.push(text.slice(from, at))
    parts.push(
      <mark key={at} className={SEARCH_MARK} data-hit="">
        {text.slice(at, at + n.length)}
      </mark>,
    )
    from = at + n.length
  }
  parts.push(text.slice(from))
  return Children.toArray(parts)
}

export const Rise = createContext(false)
export const OnPaper = createContext(false)

export const MentionsContext = createContext<((href: string) => ReactNode | null) | null>(null)
export const PathLinksContext = createContext<OpenPath | null>(null)
export const LocalLinkContext = createContext<((href: string) => boolean) | null>(null)
export const ImagesContext = createContext<((href: string, fallback: ReactNode) => ReactNode | null) | null>(null)

export function isLocalBrowserHref(href: string): boolean {
  return localAddress(href) !== null && (siteOf(href) !== null || isNarrow())
}

export function handleLocalBrowserClick(
  e: Pick<MouseEvent, "metaKey" | "ctrlKey" | "shiftKey" | "altKey" | "button" | "preventDefault">,
  href: string,
  open: (url: string) => boolean = openActiveBrowser,
): boolean {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return false
  if (!isLocalBrowserHref(href)) return false
  if (!open(href)) return false
  e.preventDefault()
  return true
}
export const RISE_MS = 160

export function settleRiseByClock(el: HTMLElement | null): (() => void) | undefined {
  if (!el) return
  const timer = window.setTimeout(() => {
    el.style.animation = "none"
  }, RISE_MS + 80)
  return () => window.clearTimeout(timer)
}
const NEVER_ENDS_A_LINE = "（「『【《〈〔“‘"
const NEVER_STARTS_A_LINE = "、。，．：；？！）」』】》〉〕”’…～,.:;!?)\\]}"
const PIECES = new RegExp(
  `\\s+|[${NEVER_ENDS_A_LINE}]*(?:[\\u2e80-\\uffff]|[^\\s\\u2e80-\\uffff]+)[${NEVER_STARTS_A_LINE}]*`,
  "g",
)
export const risePieces = (text: string): string[] => text.match(PIECES) ?? []

export function riseText(text: string): ReactNode {
  return risePieces(text).map((piece, i) =>
    piece.trim() === "" ? (
      piece
    ) : (
      // biome-ignore lint/suspicious/noArrayIndexKey: a word's place is its identity, so only new words mount
      <span key={i} ref={settleRiseByClock} className={s.MD_RISE} data-rise="">
        {piece}
      </span>
    ),
  )
}

export const Needle = createContext("")

export function useWords(children: ReactNode): ReactNode {
  const rise = useContext(Rise)
  const needle = useContext(Needle)
  return Children.map(children, (child) =>
    typeof child === "string" ? (rise ? riseText(child) : markText(child, needle)) : child,
  )
}

export const Pieces = createContext<{
  readonly parts: readonly Part[]
  readonly drawn: ReadonlySet<string> | null
} | null>(null)
export const Cards = createContext<CardRenderer | undefined>(undefined)

type Render = typeof import("./markdown-render.tsx").MarkdownRender
let Render: Render | null = null
const loaded = new Set<() => void>()
export const markdownReady: Promise<void> = import("./markdown-render.tsx").then((m) => {
  Render = m.MarkdownRender
  for (const done of loaded) done()
})
const onLoad = (done: () => void) => {
  loaded.add(done)
  return () => void loaded.delete(done)
}

export function MarkdownBody({
  source,
  needle = "",
  rise = false,
  box,
  lines = false,
  renderCard,
}: {
  source: string
  needle?: string
  rise?: boolean
  box?: Ref<HTMLDivElement>
  lines?: boolean
  renderCard?: CardRenderer
}) {
  const Ready = useSyncExternalStore(
    onLoad,
    () => Render,
    () => Render,
  )
  return (
    <Rise.Provider value={rise}>
      <Needle.Provider value={needle}>
        <Cards.Provider value={renderCard}>
          <div ref={box} className={s.MD}>
            {Ready ? <Ready source={source} lines={lines} /> : <p className={s.MD_P}>{markText(source, needle)}</p>}
          </div>
        </Cards.Provider>
      </Needle.Provider>
    </Rise.Provider>
  )
}
