import { type CardKind, cardKind, cardLangPending } from "@sma1lboy/rove-core/cards/cards.ts"
import { Children, Fragment, type MouseEvent, type ReactNode, createContext, useContext, useMemo } from "react"
import { isLoopbackHost } from "../browser/browser-url.ts"
import { t } from "../i18n/index.ts"
import { openActiveBrowser } from "../panels/panel-state.ts"
import { cn } from "../ui/cn.ts"
import { CopyButton } from "../ui/copy-button.tsx"
import { SEARCH_MARK } from "../ui/search.ts"
import { TaskBox } from "../ui/task-box.tsx"
import * as s from "../ui/transcript.ts"
import { type Block, type Inline, parseMarkdown } from "./markdown-parse.ts"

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

const Rise = createContext(false)

export const MentionsContext = createContext<((href: string) => ReactNode | null) | null>(null)
export const LocalLinkContext = createContext<((href: string) => boolean) | null>(null)

export function isLocalBrowserHref(href: string): boolean {
  try {
    const parsed = new URL(href)
    return (parsed.protocol === "http:" || parsed.protocol === "https:") && isLoopbackHost(parsed.hostname)
  } catch {
    return false
  }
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
const RISE_MS = 420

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
      <span key={i} ref={settleRiseByClock} className={s.MD_RISE}>
        {piece}
      </span>
    ),
  )
}

const HEADINGS = ["h3", "h3", "h4", "h5", "h6", "h6"] as const

function Heading({ level, children }: { level: number; children: ReactNode }) {
  const Tag = HEADINGS[Math.min(5, Math.max(0, level - 1))] ?? "h6"
  return <Tag className={s.MD_H}>{children}</Tag>
}

function each<T>(items: readonly T[], render: (item: T) => ReactNode): ReactNode[] {
  // biome-ignore lint/suspicious/noArrayIndexKey: a parsed message is never reordered
  return items.map((item, i) => <Fragment key={i}>{render(item)}</Fragment>)
}

function InlineView({ nodes, needle }: { nodes: readonly Inline[]; needle: string }): ReactNode {
  const rise = useContext(Rise)
  const mention = useContext(MentionsContext)
  const openLocal = useContext(LocalLinkContext)
  return each(nodes, (node) => {
    if (node.t === "text") return rise ? riseText(node.v) : markText(node.v, needle)
    if (node.t === "code") return <code className={s.MD_CODE}>{markText(node.v, needle)}</code>
    if (node.t === "bold") {
      return (
        <strong>
          <InlineView nodes={node.c} needle={needle} />
        </strong>
      )
    }
    if (node.t === "em") {
      return (
        <em>
          <InlineView nodes={node.c} needle={needle} />
        </em>
      )
    }
    const badge = mention?.(node.href)
    if (badge) return badge
    if (node.href.startsWith("rove://")) return <InlineView nodes={node.c} needle={needle} />
    const localHref = isLocalBrowserHref(node.href)
    return (
      <a
        className={s.MD_LINK}
        href={node.href}
        target="_blank"
        rel="noopener noreferrer"
        data-local-browser={localHref ? "true" : undefined}
        onClick={
          localHref ? (e) => void handleLocalBrowserClick(e, node.href, openLocal ?? openActiveBrowser) : undefined
        }
      >
        <InlineView nodes={node.c} needle={needle} />
      </a>
    )
  })
}

function BlockView({
  block,
  needle,
  renderCard,
}: {
  block: Block
  needle: string
  renderCard?: CardRenderer
}) {
  switch (block.t) {
    case "heading":
      return (
        <Heading level={block.level}>
          <InlineView nodes={block.c} needle={needle} />
        </Heading>
      )
    case "para":
      return (
        <p className={s.MD_P}>
          <InlineView nodes={block.c} needle={needle} />
        </p>
      )
    case "code": {
      const card = renderCard ? cardKind(block.lang) : null
      if (card && renderCard) return renderCard(card, block.v, block.open === true)
      if (renderCard && block.open && block.v === "" && cardLangPending(block.lang)) return null
      return (
        <div className={s.MD_PRE_BOX} data-md-code="">
          <pre className={cn(s.MD_PRE, "mb-0 min-w-0 flex-1")}>
            <code className="font-mono">{markText(block.v, needle)}</code>
          </pre>
          <CopyButton className={s.MD_PRE_COPY} data-md-copy="" label={t("transcript.copyCode")} text={block.v} />
        </div>
      )
    }
    case "quote":
      return (
        <blockquote className={s.MD_QUOTE}>
          <InlineView nodes={block.c} needle={needle} />
        </blockquote>
      )
    case "hr":
      return <hr className={s.MD_RULE} />
    case "list": {
      const Tag = block.ordered ? "ol" : "ul"
      return (
        <Tag start={block.start} className={`${s.MD_LIST} ${block.ordered ? "list-decimal" : "list-disc"}`}>
          {each(block.items, (item) => (
            <li
              className={item.done === undefined ? undefined : "list-none"}
              style={{ marginLeft: `${item.depth * 1.25}rem` }}
            >
              {item.done !== undefined && <TaskBox done={item.done} />}
              <InlineView nodes={item.c} needle={needle} />
            </li>
          ))}
        </Tag>
      )
    }
    case "table":
      return (
        <table className={s.MD_TABLE}>
          <tbody>
            {each(block.rows, (row) => (
              <tr>
                {each(row, (cell) => (
                  <td className={s.MD_CELL}>
                    <InlineView nodes={cell} needle={needle} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )
  }
}

export function MarkdownBody({
  source,
  needle = "",
  rise = false,
  renderCard,
}: {
  source: string
  needle?: string
  rise?: boolean
  renderCard?: CardRenderer
}) {
  const blocks = useMemo(() => parseMarkdown(source), [source])
  return (
    <Rise.Provider value={rise}>
      <div className={s.MD}>
        {each(blocks, (block) => (
          <BlockView block={block} needle={needle} renderCard={renderCard} />
        ))}
      </div>
    </Rise.Provider>
  )
}
