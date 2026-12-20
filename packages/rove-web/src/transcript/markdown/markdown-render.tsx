import { cardKind, cardLangPending } from "@sma1lboy/rove-core/cards/cards.ts"
import type { Element, ElementContent, Root as HastRoot } from "hast"
import type { Link, Nodes, Root } from "mdast"
import { Children, type ReactNode, createContext, useContext } from "react"
import ReactMarkdown, { type Components, type Options } from "react-markdown"
import remarkCjkFriendly from "remark-cjk-friendly"
import remarkGfm from "remark-gfm"
import { t } from "../../i18n/index.ts"
import { cn } from "../../ui/cn.ts"
import { CopyButton } from "../../ui/copy-button.tsx"
import { TaskBox } from "../../ui/task-box.tsx"
import * as s from "../../ui/transcript.ts"
import {
  Cards,
  LocalLinkContext,
  MentionsContext,
  Needle,
  Rise,
  handleLocalBrowserClick,
  isLocalBrowserHref,
  markText,
  riseText,
} from "./markdown-body.tsx"

const Source = createContext("")
const LINE_SUFFIX = /(?::\d+){1,2}$|#L\d+(?:-L?\d+)?$/
const CJK = /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/

export function linkTarget(url: string): string {
  if (/^(?:https?:|mailto:|rove:\/\/[a-z]+\/)/i.test(url)) return url
  if (!/^\/(?!\/)/.test(url)) return ""
  try {
    return `rove://file/${encodeURIComponent(decodeURI(url).replace(LINE_SUFFIX, ""))}`
  } catch {
    return ""
  }
}

function cutBareUrlsAtCjk() {
  const walk = (node: Nodes) => {
    if (!("children" in node)) return
    const kids = node.children as Nodes[]
    for (let i = 0; i < kids.length; i++) {
      const kid = kids[i] as Nodes
      const text = kid.type === "link" && kid.children.length === 1 ? kid.children[0] : null
      const at = text?.type === "text" ? text.value.search(CJK) : -1
      if (kid.type === "link" && text?.type === "text" && at > 0 && /^(?:https?:\/\/|www\.)/i.test(text.value)) {
        const rest = text.value.slice(at)
        if (!(kid as Link).url.endsWith(text.value)) continue
        kid.url = kid.url.slice(0, kid.url.length - rest.length)
        text.value = text.value.slice(0, at)
        kids.splice(i + 1, 0, { type: "text", value: rest })
      } else walk(kid)
    }
  }
  return (tree: Root) => walk(tree)
}

const BLOCKS = new Set(["blockquote", "ul", "ol", "li", "table", "thead", "tbody", "tr"])

function dropNewlinesBetweenBlocks() {
  const walk = (node: HastRoot | Element) => {
    if (node.type === "root" || BLOCKS.has(node.tagName))
      node.children = node.children.filter((kid) => kid.type !== "text" || !/^\n+$/.test(kid.value))
    for (const kid of node.children) if (kid.type === "element") walk(kid)
  }
  return (tree: HastRoot) => walk(tree)
}

function Words({ children }: { children?: ReactNode }): ReactNode {
  const rise = useContext(Rise)
  const needle = useContext(Needle)
  return Children.map(children, (child) =>
    typeof child === "string" ? (rise ? riseText(child) : markText(child, needle)) : child,
  )
}

function LinkView({ href, children }: { href: string; children?: ReactNode }) {
  const mention = useContext(MentionsContext)
  const openLocal = useContext(LocalLinkContext)
  const badge = href ? mention?.(href) : null
  if (badge) return badge
  if (!href || href.startsWith("rove://")) return <Words>{children}</Words>
  const localHref = isLocalBrowserHref(href)
  return (
    <a
      className={s.MD_LINK}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      data-local-browser={localHref ? "true" : undefined}
      onClick={localHref ? (e) => void handleLocalBrowserClick(e, href, openLocal ?? undefined) : undefined}
    >
      <Words>{children}</Words>
    </a>
  )
}

const textOf = (nodes: readonly ElementContent[]): string =>
  nodes.map((n) => (n.type === "text" ? n.value : n.type === "element" ? textOf(n.children) : "")).join("")

const CLOSED_FENCE = /\n[ \t]*(?:`{3,}|~{3,})[ \t]*$/

function CodeBlock({ node }: { node?: Element }) {
  const source = useContext(Source)
  const needle = useContext(Needle)
  const renderCard = useContext(Cards)
  const code = node?.children[0]
  if (code?.type !== "element") return null
  const lang = String((code.properties.className as string[] | undefined)?.[0] ?? "").replace(/^language-/, "")
  const value = textOf(code.children).replace(/\n$/, "")
  const raw = source.slice(node?.position?.start.offset ?? 0, node?.position?.end.offset ?? 0)
  const open = /^[ \t]*(?:```|~~~)/.test(raw) && !CLOSED_FENCE.test(raw)
  const card = renderCard ? cardKind(lang) : null
  if (card && renderCard) return renderCard(card, value, open)
  if (renderCard && open && value === "" && cardLangPending(lang)) return null
  return (
    <div className={s.MD_PRE_BOX} data-md-code="">
      <pre className={cn(s.MD_PRE, "mb-0 min-w-0 flex-1")}>
        <code className="font-mono">{markText(value, needle)}</code>
      </pre>
      <CopyButton className={s.MD_PRE_COPY} data-md-copy="" label={t("transcript.copyCode")} text={value} />
    </div>
  )
}

const heading =
  (Tag: "h3" | "h4" | "h5" | "h6") =>
  ({ children, className }: { children?: ReactNode; className?: string }) => (
    <Tag className={cn(s.MD_H, className)}>
      <Words>{children}</Words>
    </Tag>
  )

const isTask = (node?: Element) => (node?.properties.className as string[] | undefined)?.includes("task-list-item")

const COMPONENTS: Components = {
  h1: heading("h3"),
  h2: heading("h3"),
  h3: heading("h4"),
  h4: heading("h5"),
  h5: heading("h6"),
  h6: heading("h6"),
  p: ({ children }) => (
    <p className={s.MD_P}>
      <Words>{children}</Words>
    </p>
  ),
  strong: ({ children }) => (
    <strong>
      <Words>{children}</Words>
    </strong>
  ),
  em: ({ children }) => (
    <em>
      <Words>{children}</Words>
    </em>
  ),
  del: ({ children }) => (
    <del>
      <Words>{children}</Words>
    </del>
  ),
  code: ({ children }) => <InlineCode text={String(children ?? "")} />,
  pre: CodeBlock,
  a: ({ href, children }) => <LinkView href={href ?? ""}>{children}</LinkView>,
  img: ({ src, alt }) => <LinkView href={typeof src === "string" ? src : ""}>{alt || src}</LinkView>,
  blockquote: ({ children }) => <blockquote className={s.MD_QUOTE}>{children}</blockquote>,
  hr: () => <hr className={s.MD_RULE} />,
  ul: ({ children }) => <ul className={`${s.MD_LIST} list-disc`}>{children}</ul>,
  ol: ({ children, start }) => (
    <ol start={start} className={`${s.MD_LIST} list-decimal`}>
      {children}
    </ol>
  ),
  li: ({ node, children }) => (
    <li className={isTask(node) ? "list-none" : undefined}>
      <Words>{children}</Words>
    </li>
  ),
  input: ({ checked }) => <TaskBox done={checked === true} />,
  table: ({ children }) => <table className={s.MD_TABLE}>{children}</table>,
  th: ({ children }) => (
    <th className={cn(s.MD_CELL, "text-left font-semibold")}>
      <Words>{children}</Words>
    </th>
  ),
  td: ({ children }) => (
    <td className={s.MD_CELL}>
      <Words>{children}</Words>
    </td>
  ),
}

function InlineCode({ text }: { text: string }) {
  return <code className={s.MD_CODE}>{markText(text, useContext(Needle))}</code>
}

const REHYPE: Options["rehypePlugins"] = [dropNewlinesBetweenBlocks]
const REMARK: Options["remarkPlugins"] = [[remarkGfm, { singleTilde: false }], remarkCjkFriendly, cutBareUrlsAtCjk]

export function MarkdownRender({ source }: { source: string }) {
  return (
    <Source.Provider value={source}>
      <ReactMarkdown remarkPlugins={REMARK} rehypePlugins={REHYPE} components={COMPONENTS} urlTransform={linkTarget}>
        {source}
      </ReactMarkdown>
    </Source.Provider>
  )
}
