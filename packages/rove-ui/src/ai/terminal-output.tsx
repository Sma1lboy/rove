import { type CSSProperties, type ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react"
import { AgentGlyph } from "../agent-status"
import { Chip } from "../chip"
import { cn } from "../cn"
import { type AnsiSpan, type AnsiStyle, parseAnsi, stripAnsi } from "./ansi"
import { CODE_HEAD, CODE_TEXT } from "./code-block"
import { AI_BLOCK, AI_TINT, CopyButton } from "./copy-button"
import { clock, useElapsed } from "./elapsed"

const MAGENTA = "text-[color-mix(in_oklab,var(--primary)_55%,var(--info))]"
const CYAN = "text-[color-mix(in_oklab,var(--info)_55%,var(--success))]"
export const ANSI_TEXT: readonly string[] = [
  "text-subtle-foreground",
  AI_TINT.danger,
  AI_TINT.success,
  AI_TINT.warning,
  AI_TINT.info,
  MAGENTA,
  CYAN,
  "text-muted-foreground",
  "text-subtle-foreground",
  "text-destructive",
  "text-success",
  "text-warning",
  "text-info",
  MAGENTA,
  CYAN,
  "text-foreground",
]
const ANSI_FILL: readonly string[] = [
  "bg-foreground/12",
  "bg-[color-mix(in_oklab,var(--destructive)_22%,var(--control))]",
  "bg-[color-mix(in_oklab,var(--success)_22%,var(--control))]",
  "bg-[color-mix(in_oklab,var(--warning)_24%,var(--control))]",
  "bg-[color-mix(in_oklab,var(--info)_22%,var(--control))]",
  "bg-[color-mix(in_oklab,var(--primary)_22%,var(--control))]",
  "bg-[color-mix(in_oklab,var(--info)_14%,var(--control))]",
  "bg-foreground/20",
]
const ANSI_SOLID: readonly string[] = [
  "bg-subtle-foreground text-background",
  "bg-destructive text-background",
  "bg-success text-background",
  "bg-warning text-background",
  "bg-info text-background",
  "bg-primary text-primary-foreground",
  "bg-info text-background",
  "bg-foreground text-background",
]
const FADE = {
  none: "",
  top: "mask-[linear-gradient(to_bottom,transparent,black_1.6em)]",
  bottom: "mask-[linear-gradient(to_bottom,black_calc(100%-1.6em),transparent)]",
  both: "mask-[linear-gradient(to_bottom,transparent,black_1.6em,black_calc(100%-1.6em),transparent)]",
} as const
const NEAR = 24

function look(style: AnsiStyle): { className: string; style: CSSProperties | undefined } {
  const css: CSSProperties = {}
  const names = [
    style.bold && "font-semibold",
    style.dim && "opacity-60",
    style.italic && "italic",
    style.underline && "underline-offset-2",
    style.underline && style.strike
      ? "[text-decoration-line:underline_line-through]"
      : style.underline
        ? "underline"
        : style.strike && "line-through",
  ]
  if (style.inverse) {
    if (typeof style.fg === "string") {
      css.backgroundColor = style.fg
      css.color = "var(--background)"
    } else names.push(ANSI_SOLID[(style.fg ?? 7) % 8])
  } else {
    if (typeof style.fg === "string") css.color = style.fg
    else if (style.fg !== undefined) names.push(ANSI_TEXT[style.fg])
    if (typeof style.bg === "string") css.backgroundColor = style.bg
    else if (style.bg !== undefined) names.push(ANSI_FILL[style.bg % 8])
  }
  return { className: cn(...names), style: Object.keys(css).length ? css : undefined }
}

export function AnsiLine({ spans }: { spans: readonly AnsiSpan[] }) {
  return spans.map((span, i) => {
    const { className, style } = look(span.style)
    return className || style ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: spans of one line never reorder
      <span key={i} className={className} style={style}>
        {span.text}
      </span>
    ) : (
      span.text
    )
  })
}

const edges = (el: HTMLElement) => ({
  top: el.scrollTop > 1,
  gap: el.scrollHeight - el.scrollTop - el.clientHeight,
})

export function TerminalOutput({
  output,
  command,
  cwd,
  exitCode,
  running = false,
  since,
  duration,
  maxHeight = 320,
  header = true,
  actions,
  label = "Terminal output",
  emptyLabel = "No output",
  exitLabel = (code) => `Exit ${code}`,
  copyLabel = "Copy the output",
  copiedLabel,
  className,
}: {
  output: string
  command?: string
  cwd?: string
  exitCode?: number
  running?: boolean
  since?: number
  duration?: string
  maxHeight?: number
  header?: boolean
  actions?: ReactNode
  label?: string
  emptyLabel?: string
  exitLabel?: (code: number) => string
  copyLabel?: string
  copiedLabel?: string
  className?: string
}) {
  const box = useRef<HTMLDivElement>(null)
  const stuck = useRef(true)
  const [fade, setFade] = useState<keyof typeof FADE>("none")
  const lines = useMemo(() => {
    const all = parseAnsi(output)
    return all.length > 1 && !all.at(-1)?.length ? all.slice(0, -1) : all
  }, [output])
  const live = useElapsed(since, running)
  const took = running ? (live === undefined ? undefined : clock(live)) : duration
  const empty = !output && !running
  const settle = (el: HTMLElement) => {
    const { top, gap } = edges(el)
    stuck.current = gap <= NEAR
    setFade(top && gap > 1 ? "both" : top ? "top" : gap > 1 ? "bottom" : "none")
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: new lines are the trigger to follow the bottom
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    if (stuck.current) el.scrollTop = el.scrollHeight
    settle(el)
  }, [lines, running])
  return (
    <figure
      className={cn(AI_BLOCK, "m-0 flex min-w-0 flex-col", className)}
      data-terminal={running ? "running" : "done"}
    >
      {header && (
        <figcaption className={CODE_HEAD}>
          {cwd && (
            <span
              className="max-w-[40%] min-w-0 flex-none truncate font-mono text-meta text-subtle-foreground"
              title={cwd}
            >
              {cwd}
            </span>
          )}
          <span className={cn("flex-none font-mono text-meta font-semibold", AI_TINT.primary)} aria-hidden="true">
            $
          </span>
          <span className="min-w-0 flex-1 truncate font-mono text-meta text-foreground" title={command}>
            {command ?? label}
          </span>
          <span className="flex flex-none items-center gap-2">
            {running ? (
              <output className="flex items-center gap-1 font-sans text-meta text-subtle-foreground tabular-nums">
                <AgentGlyph state="executing" className="text-primary" />
                {took}
              </output>
            ) : (
              <>
                {took && <span className="font-sans text-meta text-subtle-foreground tabular-nums">{took}</span>}
                {exitCode !== undefined && (
                  <span key={exitCode} className="inline-flex motion-safe:animate-pop">
                    <Chip tone={exitCode === 0 ? "success" : "danger"}>{exitLabel(exitCode)}</Chip>
                  </span>
                )}
              </>
            )}
            <span className="flex items-center gap-0.5">
              {actions}
              <CopyButton text={() => stripAnsi(output)} label={copyLabel} copiedLabel={copiedLabel} />
            </span>
          </span>
        </figcaption>
      )}
      {empty ? (
        <p className={cn("m-0 px-4 font-sans text-meta text-subtle-foreground", header ? "pb-3" : "py-3")}>
          {emptyLabel}
        </p>
      ) : (
        <div
          ref={box}
          role="log"
          aria-label={label}
          aria-busy={running}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: a keyboard user scrolls the output with the arrow keys
          tabIndex={0}
          className={cn(
            CODE_TEXT,
            "min-w-0 overflow-y-auto scrollbar-quiet overscroll-contain rounded-b-[inherit] px-4 whitespace-pre-wrap wrap-anywhere [overflow-anchor:none] focus-visible:outline-none",
            header ? "pb-3" : "rounded-t-[inherit] py-3",
            FADE[fade],
          )}
          style={{ maxHeight }}
          onScroll={(e) => settle(e.currentTarget)}
        >
          {lines.map((spans, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a line is its index
            <div key={i} className="min-h-[1.6em]">
              <AnsiLine spans={spans} />
              {running && i === lines.length - 1 && (
                <span
                  aria-hidden="true"
                  className="ml-px inline-block h-[1.1em] w-[0.55em] translate-y-[0.2em] bg-foreground/70 motion-safe:animate-mark-pulse"
                />
              )}
            </div>
          ))}
        </div>
      )}
    </figure>
  )
}
