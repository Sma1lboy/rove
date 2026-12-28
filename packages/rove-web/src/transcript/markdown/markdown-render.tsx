import { cardKind, cardLangPending } from "@sma1lboy/rove-core/cards/cards.ts"
import { cn } from "@sma1lboy/rove-ui/cn.ts"
import { TaskBox } from "@sma1lboy/rove-ui/task-box.tsx"
import { createCjkPlugin } from "@streamdown/cjk"
import type { Element, ElementContent, Root as HastRoot } from "hast"
import type { Link, Nodes, Root } from "mdast"
import {
  Children,
  type ComponentType,
  type ReactElement,
  type ReactNode,
  type SyntheticEvent,
  cloneElement,
  createContext,
  isValidElement,
  useContext,
} from "react"
import {
  Block,
  type BlockProps,
  type Components,
  Streamdown,
  type StreamdownProps,
  defaultRemarkPlugins,
} from "streamdown/core"
import { mediaKind, mediaUrlKind } from "../../artifacts/artifact.ts"
import { ExternalMedia } from "../../artifacts/media.tsx"
import { linkedPath } from "../../editor/rich/links.ts"
import { t } from "../../i18n/index.ts"
import * as s from "../../ui/chat/transcript.ts"
import { CopyButton } from "../../ui/controls/copy-button.tsx"
import {
  RICH_BOX,
  RICH_BOX_DONE,
  RICH_BOX_OPEN,
  RICH_CODE,
  RICH_TICK,
  RICH_TICK_PATH,
} from "../../ui/controls/rich-text.ts"
import { MermaidBlock, isMermaid } from "../mermaid/mermaid-block.tsx"
import { InsideLink } from "../transcript-image.tsx"
import { ExternalImage } from "./external-image.tsx"
import {
  Cards,
  ImagesContext,
  LocalLinkContext,
  MentionsContext,
  Needle,
  OnPaper,
  PathLinksContext,
  Pieces,
  Rise,
  handleLocalBrowserClick,
  isLocalBrowserHref,
  markText,
  riseText,
} from "./markdown-body.tsx"
import { PaperCode } from "./paper-code.tsx"
import type { Part, Piece } from "./pieces.ts"
import { remarkTex } from "./tex-syntax.ts"
import { Tex } from "./tex-view.tsx"

const Source = createContext("")

export function linkTarget(url: string): string {
  if (/^(?:https?:|mailto:|rove:\/\/[a-z]+\/)/i.test(url)) return url
  if (!/^\/(?!\/)/.test(url)) return ""
  try {
    return `rove://file/${encodeURIComponent(decodeURI(url))}`
  } catch {
    return ""
  }
}

const PATH = "rove://path/"

export function pathTarget(url: string): string {
  if (url.startsWith(PATH)) return ""
  const path = linkedPath(url)
  return path === null ? linkTarget(url) : path && PATH + encodeURIComponent(path)
}

const CJK = /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/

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

export function dropNewlinesBetweenBlocks() {
  const walk = (node: HastRoot | Element) => {
    if (node.type === "root" || BLOCKS.has(node.tagName))
      node.children = node.children.filter((kid) => kid.type !== "text" || !/^\n+$/.test(kid.value))
    const [box, label] = node.children
    if (box?.type === "element" && box.tagName === "input" && label?.type === "text")
      label.value = label.value.trimStart()
    for (const kid of node.children) if (kid.type === "element") walk(kid)
  }
  return (tree: HastRoot) => walk(tree)
}

function useWords(children: ReactNode): ReactNode {
  const rise = useContext(Rise)
  const needle = useContext(Needle)
  return Children.map(children, (child) =>
    typeof child === "string" ? (rise ? riseText(child) : markText(child, needle)) : child,
  )
}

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

function LinkView({ href, children }: { href: string; children?: ReactNode }) {
  const mention = useContext(MentionsContext)
  const openLocal = useContext(LocalLinkContext)
  const openPath = useContext(PathLinksContext)
  const words = useWords(children)
  const inside = useContext(InsideLink)
  const open = href.startsWith(PATH) && !inside ? openPath?.(decodeURIComponent(href.slice(PATH.length))) : null
  if (open) return <PathLink open={open}>{words}</PathLink>
  const badge = href ? mention?.(href) : null
  if (badge) return badge
  if (!href || href.startsWith("rove://")) return words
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
      <InsideLink.Provider value>{words}</InsideLink.Provider>
    </a>
  )
}

const IMAGE_FILE_HREF = /^rove:\/\/(?:file|path)\/.+\.(?:png|jpe?g|gif|webp|svg)$/i
const isFile = (href: string) => href.startsWith("rove://file/") || href.startsWith(PATH)
const shownInline = (href: string) => IMAGE_FILE_HREF.test(href) || (isFile(href) && mediaKind(href) !== null)

function LinkOrImage({ href, children }: { href: string; children?: ReactNode }) {
  const image = useContext(ImagesContext)
  const link = <LinkView href={href}>{children}</LinkView>
  const media = mediaUrlKind(href)
  if (media) return <ExternalMedia key={href} src={href} kind={media} fallback={link} />
  if (!shownInline(href)) return link
  if (href.startsWith(PATH) && mediaKind(href) === null)
    return (
      <>
        {link} {image?.(href, null)}
      </>
    )
  return image?.(href, link) || link
}

function MdImage({ src, alt }: { src: string; alt: string }) {
  const image = useContext(ImagesContext)
  const streaming = useContext(Rise)
  if (!src && streaming) return null
  const name = src.startsWith(PATH) ? decodeURIComponent(src.slice(PATH.length)).split("/").pop() : src
  const link = <LinkView href={src}>{alt || name}</LinkView>
  const media = mediaUrlKind(src)
  if (media) return <ExternalMedia key={src} src={src} kind={media} fallback={link} />
  if (/^https?:\/\//i.test(src)) return <ExternalImage src={src} alt={alt} fallback={link} />
  return (isFile(src) && image?.(src, link)) || link
}

const textOf = (nodes: readonly ElementContent[]): string =>
  nodes.map((n) => (n.type === "text" ? n.value : n.type === "element" ? textOf(n.children) : "")).join("")

const CLOSED_FENCE = /\n[ \t>]*(?:`{3,}|~{3,})[ \t]*$/

function CodeBlock({ node }: { node?: Element }) {
  const source = useContext(Source)
  const needle = useContext(Needle)
  const renderCard = useContext(Cards)
  const paper = useContext(OnPaper)
  const code = node?.children[0]
  if (code?.type !== "element") return null
  const lang = String((code.properties.className as string[] | undefined)?.[0] ?? "").replace(/^language-/, "")
  const value = textOf(code.children).replace(/\n$/, "")
  const raw = source.slice(node?.position?.start.offset ?? 0, node?.position?.end.offset ?? 0)
  const open = /^[ \t]*(?:```|~~~)/.test(raw) && !CLOSED_FENCE.test(raw)
  const card = renderCard ? cardKind(lang) : null
  if (card && renderCard) return renderCard(card, value, open)
  if (renderCard && open && value === "" && cardLangPending(lang)) return null
  const plain = (
    <pre className={cn(s.MD_PRE, "mb-0 min-w-0 flex-1")}>
      <code className="font-mono">{markText(value, needle)}</code>
    </pre>
  )
  const copy = <CopyButton className={s.MD_PRE_COPY} data-md-copy="" label={t("transcript.copyCode")} text={value} />
  if (isMermaid(lang)) {
    const found = needle.trim() !== "" && value.toLowerCase().includes(needle.trim().toLowerCase())
    return <MermaidBlock source={value} writing={open} found={found} plain={plain} copy={copy} />
  }
  if (paper)
    return (
      <div className={RICH_CODE} data-paper-code="">
        <PaperCode source={value} language={lang} found={needle.trim() ? markText(value, needle) : null} />
      </div>
    )
  return (
    <div className={s.MD_PRE_BOX} data-md-code="">
      {plain}
      {copy}
    </div>
  )
}

const heading = (
  Tag: "h3" | "h4" | "h5" | "h6",
  level: number,
  { children, className }: { children?: ReactNode; className?: string },
) => (
  <Tag className={cn(s.MD_H, className)} data-level={level}>
    {useWords(children)}
  </Tag>
)

function Check({ done }: { done: boolean }) {
  if (!useContext(OnPaper))
    return (
      <span className="-ml-1">
        <TaskBox done={done} />
      </span>
    )
  return (
    <span
      role="img"
      aria-label={t(done ? "docs.taskDone" : "docs.taskOpen")}
      className={cn(RICH_BOX, "cursor-default!", done ? RICH_BOX_DONE : RICH_BOX_OPEN)}
      data-align-skip="the tick sits inside its box"
    >
      <svg viewBox="0 0 16 16" className={RICH_TICK} aria-hidden="true">
        <path d={RICH_TICK_PATH} />
      </svg>
    </span>
  )
}

const isTask = (node?: Element) => (node?.properties.className as string[] | undefined)?.includes("task-list-item")

function TexBox({ node }: { node?: Element }) {
  const { tex, raw, display } = (node?.properties ?? {}) as { tex?: string; raw?: string; display?: boolean }
  if (tex === undefined || raw === undefined) return null
  return (
    <span className={display ? "block" : undefined} data-tex={tex}>
      <Tex source={tex} raw={raw} display={display === true} />
    </span>
  )
}

const COMPONENTS: Components = {
  h1: (p) => heading("h3", 1, p),
  h2: (p) => heading("h3", 2, p),
  h3: (p) => heading("h4", 3, p),
  h4: (p) => heading("h5", 4, p),
  h5: (p) => heading("h6", 5, p),
  h6: (p) => heading("h6", 6, p),
  p: ({ children }) => <p className={s.MD_P}>{useWords(children)}</p>,
  strong: ({ children }) => <strong>{useWords(children)}</strong>,
  em: ({ children }) => <em>{useWords(children)}</em>,
  del: ({ children }) => <del>{useWords(children)}</del>,
  code: ({ children }) => <InlineCode text={String(children ?? "")} />,
  pre: CodeBlock,
  a: ({ href, children }) => <LinkOrImage href={href ?? ""}>{children}</LinkOrImage>,
  img: ({ src, alt }) => <MdImage src={typeof src === "string" ? src : ""} alt={alt ?? ""} />,
  blockquote: ({ children }) => <blockquote className={s.MD_QUOTE}>{children}</blockquote>,
  hr: () => <hr className={s.MD_RULE} />,
  ul: ({ children }) => <ul className={`${s.MD_LIST} list-disc`}>{children}</ul>,
  ol: ({ children, start }) => (
    <ol start={start} className={`${s.MD_LIST} list-decimal`}>
      {children}
    </ol>
  ),
  li: ({ node, children }) => <li className={isTask(node) ? "relative list-none" : undefined}>{useWords(children)}</li>,
  input: ({ checked }) => <Check done={checked === true} />,
  table: ({ children }) => <table className={s.MD_TABLE}>{children}</table>,
  th: ({ children }) => <th className={cn(s.MD_CELL, "text-left font-semibold")}>{useWords(children)}</th>,
  td: ({ children }) => <td className={s.MD_CELL}>{useWords(children)}</td>,
  thead: "thead",
  tbody: "tbody",
  tr: "tr",
  sup: "sup",
  sub: "sub",
  section: "section",
  "rove-tex": TexBox,
}

const LINED = [
  "p",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "li",
  "pre",
  "blockquote",
  "td",
  "th",
  "hr",
  "rove-tex",
] as const

type Drawn = (props: { node?: Element }) => ReactNode

const Skipped = createContext(0)

function withLines(draw: Drawn): Drawn {
  return function Lined(props) {
    const drawn = draw(props)
    const skip = useContext(Skipped)
    const at = props.node?.position
    if (!at || !isValidElement(drawn) || typeof drawn.type !== "string") return drawn
    const marked = drawn as ReactElement<Record<string, unknown>>
    return cloneElement(marked, { "data-lines": `${at.start.line + skip}-${at.end.line + skip}` })
  }
}

const LINED_COMPONENTS: Components = {
  ...COMPONENTS,
  ...Object.fromEntries(LINED.map((tag) => [tag, withLines(COMPONENTS[tag] as Drawn)])),
}

const inside =
  (tag: "ul" | "ol" | "table" | "thead" | "tbody") => (props: { node?: Element; children?: ReactNode }) => {
    const Tag = COMPONENTS[tag] as ComponentType<typeof props> | "thead" | "tbody"
    const outer = tag !== "ul" && tag !== "ol" ? true : props.node?.position?.start.offset === 0
    return outer ? props.children : <Tag {...props} />
  }

const LIST_COMPONENTS: Components = { ...LINED_COMPONENTS, ul: inside("ul"), ol: inside("ol") }
const HEAD_COMPONENTS: Components = { ...LINED_COMPONENTS, table: inside("table"), tbody: () => null }
const ROW_COMPONENTS: Components = {
  ...LINED_COMPONENTS,
  table: inside("table"),
  thead: () => null,
  tbody: inside("tbody"),
}

function PieceView({ piece, props, components }: { piece: Piece; props: BlockProps; components: Components }) {
  return (
    <Skipped.Provider value={piece.skip}>
      <BlockWithSource {...props} components={components} content={piece.text} />
    </Skipped.Provider>
  )
}

function Gap({ kind, piece }: { kind: Part["kind"]; piece: Piece }) {
  const gap = {
    "data-gap": piece.from,
    "aria-hidden": true,
    style: { height: `calc(var(--char-px, 0.3) * ${piece.text.length} * 1px)` },
  }
  if (kind === "list") return <li className="list-none" {...gap} />
  return kind === "table" ? <tr {...gap} /> : <div {...gap} />
}

function PartView({ part, drawn, props }: { part: Part; drawn: ReadonlySet<string> | null; props: BlockProps }) {
  const { kind, head, pieces } = part
  const components = { plain: LINED_COMPONENTS, list: LIST_COMPONENTS, table: ROW_COMPONENTS }[kind]
  const body = pieces.map((piece) => {
    const shown = !drawn || drawn.has(piece.key)
    const own = shown ? (
      <PieceView key={piece.key} piece={piece} props={props} components={components} />
    ) : (
      <Gap key={piece.key} kind={kind} piece={piece} />
    )
    if (kind === "plain") return own
    const at = `${shown} ${piece.key}`
    return kind === "table" ? (
      <tbody key={at}>{own}</tbody>
    ) : (
      <div key={at} role="presentation" className="contents" data-piece="">
        {own}
      </div>
    )
  })
  if (kind === "plain") return body
  if (kind === "table")
    return (
      <table className={s.MD_TABLE}>
        <Skipped.Provider value={(pieces[0] as Piece).skip}>
          <BlockWithSource {...props} components={HEAD_COMPONENTS} content={head} />
        </Skipped.Provider>
        {body}
      </table>
    )
  const start = Number.parseInt(head, 10)
  return Number.isNaN(start) ? (
    <ul className={`${s.MD_LIST} list-disc`}>{body}</ul>
  ) : (
    <ol start={start === 1 ? undefined : start} className={`${s.MD_LIST} list-decimal`}>
      {body}
    </ol>
  )
}

function PartsBlock(props: BlockProps) {
  const pieces = useContext(Pieces)
  return pieces?.parts.map((part) => <PartView key={part.key} part={part} drawn={pieces.drawn} props={props} />)
}

const asOne = (source: string) => [source]

function InlineCode({ text }: { text: string }) {
  return <code className={s.MD_CODE}>{markText(text, useContext(Needle))}</code>
}

function BlockWithSource(props: BlockProps) {
  return (
    <Source.Provider value={props.content}>
      <Block {...props} />
    </Source.Provider>
  )
}

export const SHARED: StreamdownProps = {
  components: COMPONENTS,
  remarkPlugins: [...Object.values(defaultRemarkPlugins), cutBareUrlsAtCjk],
  rehypePlugins: [dropNewlinesBetweenBlocks],
  plugins: { cjk: createCjkPlugin({ singleTilde: false }) },
  urlTransform: linkTarget,
  controls: false,
  prefix: "sd",
}

const REMARK: StreamdownProps["remarkPlugins"] = [...(SHARED.remarkPlugins ?? []), remarkTex]

const REMEND: StreamdownProps["remend"] = { katex: false, inlineKatex: false }
/** Finishing a half-typed link turns the `\` of an unfinished `\]` into a closed formula. */
const REMEND_TEX: StreamdownProps["remend"] = { ...REMEND, links: false, images: false }

export function MarkdownRender({ source, lines = false }: { source: string; lines?: boolean }) {
  const streaming = useContext(Rise)
  const paths = useContext(PathLinksContext) !== null
  const pieces = useContext(Pieces) !== null
  return (
    <Source.Provider value={source}>
      <Streamdown
        {...SHARED}
        remarkPlugins={REMARK}
        components={lines ? LINED_COMPONENTS : COMPONENTS}
        urlTransform={paths ? pathTarget : linkTarget}
        mode={streaming || pieces ? "streaming" : "static"}
        remend={/\\[[(]/.test(source) ? REMEND_TEX : REMEND}
        BlockComponent={pieces ? PartsBlock : BlockWithSource}
        {...(pieces ? { parseIncompleteMarkdown: false, parseMarkdownIntoBlocksFn: asOne } : {})}
      >
        {source}
      </Streamdown>
    </Source.Provider>
  )
}
