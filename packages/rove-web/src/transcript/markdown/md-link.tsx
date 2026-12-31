import { cn } from "@sma1lboy/rove-ui/cn.ts"
import { type MouseEvent, type ReactNode, type SyntheticEvent, useContext, useRef } from "react"
import { codeAddress } from "../../browser/browser-url.ts"
import { isTouch } from "../../keys/key-hints.ts"
import { openTerminalLink } from "../../terminal/xterm/term-open-link.ts"
import * as s from "../../ui/chat/transcript.ts"
import { InsideLink } from "../transcript-image.tsx"
import {
  LocalLinkContext,
  MentionsContext,
  PathLinksContext,
  handleLocalBrowserClick,
  isLocalBrowserHref,
  useWords,
} from "./markdown-body.tsx"

export const PATH = "rove://path/"
const CLICK_SLOP = 4

function PathLink({ open, children }: { open: () => void; children: ReactNode }) {
  const go = (e: SyntheticEvent) => {
    e.preventDefault()
    e.stopPropagation()
    open()
  }
  return (
    <a
      className={cn(s.MD_LINK, "cursor-pointer")}
      // biome-ignore lint/a11y/useSemanticElements: an <a> without an address is no link to a screen reader
      role="link"
      tabIndex={0}
      data-path-link=""
      // biome-ignore lint/a11y/useValidAnchor: a button cannot wrap over lines, and a file has no address to give
      onClick={go}
      onKeyDown={(e) => e.key === "Enter" && go(e)}
    >
      <InsideLink.Provider value>{children}</InsideLink.Provider>
    </a>
  )
}

export function LinkView({ href, code, children }: { href: string; code?: true; children?: ReactNode }) {
  const mention = useContext(MentionsContext)
  const openLocal = useContext(LocalLinkContext)
  const openPath = useContext(PathLinksContext)
  const words = useWords(children)
  const inside = useContext(InsideLink)
  const pressed = useRef({ x: 0, y: 0 })
  const open = href.startsWith(PATH) && !inside ? openPath?.(decodeURIComponent(href.slice(PATH.length))) : null
  if (open) return <PathLink open={open}>{words}</PathLink>
  const badge = href ? mention?.(href) : null
  if (badge) return badge
  if (!href || href.startsWith("rove://")) return words
  if (code && isTouch()) return <PathLink open={() => openTerminalLink(href)}>{words}</PathLink>
  const localHref = isLocalBrowserHref(href)
  const go = (e: MouseEvent) => {
    const moved = e.detail > 0 && Math.hypot(e.clientX - pressed.current.x, e.clientY - pressed.current.y) > CLICK_SLOP
    if (code && moved) e.preventDefault()
    else if (localHref) handleLocalBrowserClick(e, href, openLocal ?? undefined)
  }
  return (
    <a
      className={s.MD_LINK}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      draggable={code ? false : undefined}
      data-local-browser={localHref ? "true" : undefined}
      onMouseDown={(e) => {
        pressed.current = { x: e.clientX, y: e.clientY }
      }}
      onClick={code || localHref ? go : undefined}
    >
      <InsideLink.Provider value>{words}</InsideLink.Provider>
    </a>
  )
}

export function InlineCode(props: { text: string; writing: boolean; children: ReactNode }) {
  const inside = useContext(InsideLink)
  const href = inside || props.writing ? null : codeAddress(props.text)
  const code = <code className={s.MD_CODE}>{props.children}</code>
  return href ? (
    <LinkView href={href} code>
      {code}
    </LinkView>
  ) : (
    code
  )
}
