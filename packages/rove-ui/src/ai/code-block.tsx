import { type CSSProperties, type ReactNode, type RefObject, useLayoutEffect, useMemo, useRef, useState } from "react"
import { Chevron } from "../chevron"
import { cn } from "../cn"
import { Icon } from "../icon"
import { iconButton } from "../recipes"
import { type Token, type TokenKind, languageLabel, tokenize } from "./code-tokens"
import { AI_BLOCK, AI_FOCUS, AI_TINT, CopyButton } from "./copy-button"

export const CODE_TONE: Readonly<Record<TokenKind, string>> = {
  plain: "",
  comment: "text-subtle-foreground italic",
  string: AI_TINT.success,
  keyword: AI_TINT.primary,
  number: AI_TINT.warning,
  call: AI_TINT.info,
  key: "text-foreground font-medium",
  add: AI_TINT.success,
  del: AI_TINT.danger,
  meta: "text-subtle-foreground",
}
export const CODE_HEAD = "flex min-h-9 min-w-0 items-center gap-2 pr-1 pl-4 touch:min-h-11"
export const CODE_LABEL = "min-w-0 truncate font-mono text-meta text-subtle-foreground"
export const CODE_TEXT = "font-mono text-meta leading-[1.6] text-foreground [tab-size:2]"
const LINE_EM = 1.6
const MORE = `flex min-h-8 w-full cursor-pointer items-center justify-center gap-1 rounded-b-[inherit] font-sans text-meta font-medium text-subtle-foreground transition-colors duration-120 ease-out hover:bg-foreground/4 hover:text-foreground motion-reduce:transition-none touch:min-h-11 ${AI_FOCUS} focus-visible:-outline-offset-2!`

export function CodeLine({ tokens }: { tokens: readonly Token[] }) {
  return tokens.length
    ? tokens.map(([kind, text], i) =>
        kind === "plain" ? (
          text
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: tokens of one line never reorder
          <span key={i} className={CODE_TONE[kind]}>
            {text}
          </span>
        ),
      )
    : "\n"
}

export const FADE_RIGHT = "mask-[linear-gradient(to_right,black_calc(100%-24px),transparent)]"

export function useMoreRight(ref: RefObject<HTMLElement | null>): [boolean, () => void] {
  const [more, setMore] = useState(false)
  const measure = () => {
    const el = ref.current
    if (el) setMore(el.scrollWidth - el.clientWidth - el.scrollLeft > 1)
  }
  useLayoutEffect(measure)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver !== "function") return
    const watch = new ResizeObserver(() => setMore(el.scrollWidth - el.clientWidth - el.scrollLeft > 1))
    watch.observe(el)
    return () => watch.disconnect()
  }, [ref])
  return [more, measure]
}

export function CodeBlock({
  code,
  language,
  filename,
  lineNumbers = false,
  startLine = 1,
  highlight = true,
  wrap = false,
  wrapToggle = false,
  maxLines = 16,
  header = true,
  actions,
  copyLabel,
  copiedLabel,
  wrapLabel = "Wrap long lines",
  moreLabel = (lines) => `Show all ${lines} lines`,
  lessLabel = "Show less",
  className,
}: {
  code: string
  language?: string
  filename?: string
  lineNumbers?: boolean
  startLine?: number
  highlight?: boolean
  wrap?: boolean
  wrapToggle?: boolean
  maxLines?: number
  header?: boolean
  actions?: ReactNode
  copyLabel?: string
  copiedLabel?: string
  wrapLabel?: string
  moreLabel?: (lines: number) => string
  lessLabel?: string
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const [flipped, setFlipped] = useState(false)
  const wrapped = wrap !== flipped
  const pre = useRef<HTMLPreElement>(null)
  const [more, onScroll] = useMoreRight(pre)
  const text = code.replace(/\n$/, "")
  const lines = useMemo(() => tokenize(text, highlight ? language : ""), [text, language, highlight])
  const long = maxLines > 0 && lines.length > maxLines + 2
  const shown = long && !open ? maxLines : lines.length
  const gutter = String(startLine + lines.length - 1).length
  const lang = languageLabel(language)
  return (
    <figure className={cn(AI_BLOCK, "group/code relative m-0 flex min-w-0 flex-col", className)} data-code={lang}>
      {header ? (
        <figcaption className={CODE_HEAD}>
          {filename && <Icon name="file" className="text-subtle-foreground" />}
          <span className={CODE_LABEL} title={filename}>
            {filename ?? (lang || "text")}
          </span>
          {filename && lang && <span className="flex-none font-mono text-meta text-subtle-foreground">{lang}</span>}
          <span className="ml-auto flex flex-none items-center gap-0.5">
            {actions}
            {wrapToggle && (
              <button
                type="button"
                title={wrapLabel}
                aria-label={wrapLabel}
                aria-pressed={wrapped}
                className={cn(iconButton({ small: true, on: wrapped }), AI_FOCUS)}
                onClick={() => setFlipped(!flipped)}
              >
                <Icon name="text-wrap" />
              </button>
            )}
            <CopyButton text={text} label={copyLabel} copiedLabel={copiedLabel} />
          </span>
        </figcaption>
      ) : (
        <span className="absolute top-1 right-1 z-1 touch:top-0.5 rounded-icon bg-control opacity-0 transition-opacity duration-120 group-focus/code:opacity-100 group-has-focus/code:opacity-100 group-hover/code:opacity-100 motion-reduce:transition-none touch:opacity-100">
          <CopyButton text={text} label={copyLabel} copiedLabel={copiedLabel} />
        </span>
      )}
      <pre
        ref={pre}
        onScroll={onScroll}
        tabIndex={wrapped ? undefined : 0}
        className={cn(
          CODE_TEXT,
          "m-0 min-w-0 overflow-y-hidden px-4 transition-[max-height] duration-180 ease-snap motion-reduce:transition-none focus-visible:outline-none",
          header ? "pb-3" : "py-3 touch:mr-12",
          wrapped ? "whitespace-pre-wrap wrap-anywhere" : "overflow-x-auto scrollbar-quiet",
          long && !open ? "mask-[linear-gradient(to_bottom,black_calc(100%-3.2em),transparent)]" : more && FADE_RIGHT,
        )}
        style={long && !wrapped ? { maxHeight: `calc(${shown * LINE_EM}em + ${header ? 12 : 24}px)` } : undefined}
      >
        <code>
          {(long && !open && wrapped ? lines.slice(0, maxLines) : lines).map((tokens, i) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: a line is its index
              key={i}
              data-n={lineNumbers ? startLine + i : undefined}
              style={lineNumbers ? ({ "--gutter": `${gutter}ch` } as CSSProperties) : undefined}
              className={cn(
                "block",
                lineNumbers &&
                  "before:mr-4 before:inline-block before:w-(--gutter) before:text-right before:text-subtle-foreground before:tabular-nums before:content-[attr(data-n)] before:select-none",
                lineNumbers &&
                  wrapped &&
                  "pl-[calc(var(--gutter)+1rem)] -indent-[calc(var(--gutter)+1rem)] before:indent-0",
              )}
            >
              <CodeLine tokens={tokens} />
            </span>
          ))}
        </code>
      </pre>
      {long && (
        <button type="button" className={MORE} aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? lessLabel : moreLabel(lines.length)}
          <Chevron className={open ? "rotate-180" : ""} />
        </button>
      )}
    </figure>
  )
}
