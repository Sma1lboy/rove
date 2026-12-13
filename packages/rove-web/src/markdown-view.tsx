import { cardKind, cardLangPending } from "@sma1lboy/rove-core/cards/cards.ts"
import { Children, Fragment, type ReactNode, createContext, useContext, useMemo } from "react"
import { CardView } from "./cards/card-view.tsx"
import { type Block, type Inline, parseMarkdown } from "./markdown-parse.ts"
import { Mark } from "./ui/glyph.tsx"
import { SEARCH_MARK } from "./ui/search.ts"
import * as s from "./ui/transcript.ts"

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

function riseText(text: string): ReactNode {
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
    return (
      <a className={s.MD_LINK} href={node.href} target="_blank" rel="noopener noreferrer">
        <InlineView nodes={node.c} needle={needle} />
      </a>
    )
  })
}

// Read-only twin of the checkbox in ui/browser-picker-row.tsx.
function TaskBox({ done }: { done: boolean }) {
  return (
    <span
      role="img"
      aria-label={done ? "done" : "not done"}
      className={`mr-1.5 -ml-5 inline-grid size-4 translate-y-[3px] place-items-center rounded-sm border-hairline ${done ? "border-accent bg-accent text-paper" : "border-line-active bg-surface text-transparent"}`}
    >
      <Mark is="check" />
    </span>
  )
}

function BlockView({ block, needle, cards }: { block: Block; needle: string; cards: boolean }) {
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
      const card = cards ? cardKind(block.lang) : null
      if (card) return <CardView kind={card} body={block.v} open={block.open === true} />
      if (cards && block.open && block.v === "" && cardLangPending(block.lang)) return null
      return (
        <pre className={s.MD_PRE}>
          <code className="font-mono">{markText(block.v, needle)}</code>
        </pre>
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

export function MarkdownView({
  source,
  needle = "",
  rise = false,
  cards = false,
}: { source: string; needle?: string; rise?: boolean; cards?: boolean }) {
  const blocks = useMemo(() => parseMarkdown(source), [source])
  return (
    <Rise.Provider value={rise}>
      <div className={s.MD}>
        {each(blocks, (block) => (
          <BlockView block={block} needle={needle} cards={cards} />
        ))}
      </div>
    </Rise.Provider>
  )
}
