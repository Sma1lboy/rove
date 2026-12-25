import { type ReactNode, memo, useMemo } from "react"
import { cn } from "../cn"
import { Mark } from "../glyph"
import { tickBox } from "../task-box"
import { CodeBlock } from "./code-block"
import { AI_TINT } from "./copy-button"
import { type Block, parse, settle } from "./markdown-parse"

export const MARKDOWN =
  "flex max-w-full min-w-0 flex-col gap-3 font-sans text-title leading-[1.6] text-foreground wrap-anywhere [&_li>ol]:mt-1.5 [&_li>ul]:mt-1.5"
export const MARKDOWN_CODE =
  "rounded-[calc(var(--radius-item)/2)] bg-foreground/6 box-decoration-clone px-1.25 py-px font-mono text-[0.92em] text-[color-mix(in_oklab,currentColor_85%,var(--foreground))]"
export const MARKDOWN_LINK = `${AI_TINT.primary} underline decoration-primary/35 underline-offset-3 transition-[text-decoration-color] duration-120 ease-out hover:decoration-primary motion-reduce:transition-none rounded-[calc(var(--radius-item)/2)] focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-ring`
const CARET =
  "after:ml-1 after:inline-block after:size-[0.55em] after:rounded-full after:bg-primary after:align-baseline after:content-[''] motion-safe:after:animate-mark-pulse"
const HEADING = [
  "mt-2 text-[calc(var(--fs-display)+4px)] leading-[1.3] font-semibold tracking-[-0.01em] first:mt-0",
  "mt-2 text-display leading-[1.35] font-semibold tracking-[-0.005em] first:mt-0",
  "mt-1 text-title font-semibold first:mt-0",
  "text-title font-medium text-muted-foreground",
] as const

const INLINE =
  /(`+)([^`]|[^`].*?[^`])\1(?!`)|\*\*(?=\S)(.+?)\*\*|__(?=\S)(.+?)__|~~(?=\S)(.+?)~~|\*(?=\S)(.+?)\*|(?<![\w\\])_(?=\S)(.+?)_(?!\w)|(!?)\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)|(https?:\/\/[^\s<>]*[^\s<>.,;:!?)\]'"])|\\([\\`*_{}[\]()#+\-.!|~>])|( {2,}\n|\\\n)/s

const safeHref = (href: string): string | undefined =>
  /^(https?:|mailto:|tel:|\/|#|\.{1,2}\/)/i.test(href) ? href : undefined

function Link({ href, children }: { href: string; children: ReactNode }) {
  const safe = safeHref(href)
  if (!safe) return <>{children}</>
  const outside = /^https?:/i.test(safe)
  return (
    <a
      href={safe}
      className={MARKDOWN_LINK}
      target={outside ? "_blank" : undefined}
      rel={outside ? "noreferrer noopener" : undefined}
    >
      {children}
    </a>
  )
}

export function inline(text: string, depth = 0): ReactNode[] {
  const out: ReactNode[] = []
  let rest = text
  let key = 0
  while (rest) {
    const hit = depth < 6 ? rest.match(INLINE) : null
    if (!hit || hit.index === undefined) {
      out.push(rest)
      break
    }
    if (hit.index > 0) out.push(rest.slice(0, hit.index))
    const all = hit[0]
    const [, , code, bold, bold2, strike, em, em2, image, label, href, bare, escaped, br] = hit
    const k = key++
    if (code !== undefined)
      out.push(
        <code key={k} className={MARKDOWN_CODE}>
          {code}
        </code>,
      )
    else if (bold ?? bold2)
      out.push(
        <strong key={k} className="font-semibold">
          {inline(bold ?? bold2 ?? "", depth + 1)}
        </strong>,
      )
    else if (strike)
      out.push(
        <s key={k} className="text-muted-foreground">
          {inline(strike, depth + 1)}
        </s>,
      )
    else if (em ?? em2) out.push(<em key={k}>{inline(em ?? em2 ?? "", depth + 1)}</em>)
    else if (href !== undefined)
      out.push(
        image && /^https?:/i.test(href) ? (
          <img key={k} src={href} alt={label ?? ""} loading="lazy" className="inline-block max-w-full rounded-item" />
        ) : (
          <Link key={k} href={href}>
            {inline(label || href, depth + 1)}
          </Link>
        ),
      )
    else if (bare)
      out.push(
        <Link key={k} href={bare}>
          {bare}
        </Link>,
      )
    else if (escaped) out.push(escaped)
    else if (br) out.push(<br key={k} />)
    rest = rest.slice(hit.index + all.length)
  }
  return out
}

function ListItems({ block, live }: { block: Extract<Block, { kind: "list" }>; live: boolean }) {
  return block.items.map((item, i) => {
    const [first, ...rest] = item.blocks
    const lead = first?.kind === "paragraph" ? first : undefined
    const last = live && i === block.items.length - 1
    return (
      // biome-ignore lint/suspicious/noArrayIndexKey: list items keep their order
      <li key={i} className={cn("pl-0.5", item.task !== null && "relative list-none")}>
        {item.task !== null && (
          <span
            role="img"
            aria-label={item.task ? "done" : "not done"}
            className={`absolute top-[0.3em] -left-5 ${tickBox(item.task)}`}
          >
            <Mark is="check" />
          </span>
        )}
        {lead && (
          <span className={cn(item.task && "text-muted-foreground", last && !rest.length && CARET)}>
            {inline(lead.text)}
          </span>
        )}
        {(lead ? rest : item.blocks).map((child, c) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: blocks keep their order
          <BlockView key={c} block={child} live={last && c === (lead ? rest : item.blocks).length - 1} />
        ))}
      </li>
    )
  })
}

function BlockView({ block, live }: { block: Block; live: boolean }) {
  switch (block.kind) {
    case "heading": {
      const Tag = `h${Math.min(block.depth, 6)}` as "h1"
      return <Tag className={cn("m-0", HEADING[Math.min(block.depth, 4) - 1], live && CARET)}>{inline(block.text)}</Tag>
    }
    case "paragraph":
      return <p className={cn("m-0", live && CARET)}>{inline(block.text)}</p>
    case "code":
      return <CodeBlock code={block.code} language={block.language} maxLines={live ? 0 : 24} />
    case "rule":
      return <hr className="my-1 h-0 border-0 border-t-hairline border-border/60" />
    case "quote":
      return (
        <blockquote className="m-0 flex flex-col gap-2 border-0 border-l-2 border-solid border-border-strong/35 pl-3.5 text-muted-foreground">
          {block.blocks.map((child, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: blocks keep their order
            <BlockView key={i} block={child} live={live && i === block.blocks.length - 1} />
          ))}
        </blockquote>
      )
    case "list": {
      const Tag = block.ordered ? "ol" : "ul"
      return (
        <Tag
          start={block.ordered && block.start !== 1 ? block.start : undefined}
          className={cn(
            "m-0 flex flex-col gap-1.5 pl-5.5 marker:text-subtle-foreground",
            block.ordered ? "list-decimal marker:font-mono marker:text-meta marker:tabular-nums" : "list-disc",
          )}
        >
          <ListItems block={block} live={live} />
        </Tag>
      )
    }
    case "table":
      return (
        <div className="max-w-full overflow-x-auto scrollbar-thin rounded-item outline-hairline outline-border/60">
          <table className="w-full border-collapse text-left text-body tabular-nums">
            <thead>
              <tr>
                {block.head.map((cell, c) => (
                  <th
                    // biome-ignore lint/suspicious/noArrayIndexKey: columns keep their order
                    key={c}
                    scope="col"
                    style={{ textAlign: block.align[c] }}
                    className="bg-control/60 px-3 py-2 text-meta font-medium whitespace-nowrap text-muted-foreground"
                  >
                    {inline(cell)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, r) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: rows keep their order
                <tr key={r} className={live && r === block.rows.length - 1 ? "motion-safe:animate-fade-in" : undefined}>
                  {row.map((cell, c) => (
                    <td
                      // biome-ignore lint/suspicious/noArrayIndexKey: columns keep their order
                      key={c}
                      style={{ textAlign: block.align[c] }}
                      className="border-0 border-t-hairline border-solid border-border/60 px-3 py-2 align-top"
                    >
                      {inline(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
  }
}

const Settled = memo(
  function Settled({ block }: { block: Block; raw: string }) {
    return <BlockView block={block} live={false} />
  },
  (a, b) => a.raw === b.raw,
)

export function Markdown({
  children,
  streaming = false,
  className,
}: {
  children: string
  streaming?: boolean
  className?: string
}) {
  const blocks = useMemo(() => parse(streaming ? settle(children) : children), [children, streaming])
  return (
    <div className={cn(MARKDOWN, className)} data-streaming={streaming || undefined}>
      {blocks.map((block, i) =>
        streaming && i === blocks.length - 1 ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: blocks only grow at the end
          <BlockView key={i} block={block} live />
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: blocks only grow at the end
          <Settled key={i} block={block} raw={block.raw} />
        ),
      )}
    </div>
  )
}
