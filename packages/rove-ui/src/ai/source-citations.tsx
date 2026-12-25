import { useId, useState } from "react"
import { Chevron } from "../chevron"
import { cn } from "../cn"
import { Icon } from "../icon"
import { Fold } from "../motion"
import { AI_FOCUS, AI_TINT } from "./copy-button"
import { TOOL_ROW } from "./tool-call"

export interface Source {
  readonly id: string
  readonly title: string
  readonly url: string
  readonly snippet?: string
  readonly date?: string
  readonly icon?: string
}

export function sourceHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "")
  } catch {
    return url
  }
}

const safe = (url: string): string | undefined => (/^https?:\/\//i.test(url) ? url : undefined)
const OUT = { target: "_blank", rel: "noreferrer noopener" } as const

export function SourceMark({ source, className }: { source: Source; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        `grid size-4.5 flex-none place-items-center overflow-hidden rounded-full bg-primary-soft font-sans text-[10px] leading-none font-semibold uppercase ${AI_TINT.primary}`,
        className,
      )}
    >
      {source.icon ? (
        <img src={source.icon} alt="" draggable={false} className="size-full object-cover" />
      ) : (
        [...sourceHost(source.url)][0]
      )}
    </span>
  )
}

export function Citation({ index, source }: { index: number; source: Source }) {
  const card = useId()
  return (
    <span className="group/cite relative inline-block align-baseline">
      <a
        href={safe(source.url)}
        {...OUT}
        aria-describedby={card}
        className={`mx-0.5 inline-grid h-4.5 min-w-4.5 -translate-y-px place-items-center rounded-control bg-control px-1 align-middle font-sans text-[11px] leading-none font-medium text-muted-foreground no-underline tabular-nums transition-colors duration-120 ease-out hover:bg-selected hover:text-foreground motion-reduce:transition-none ${AI_FOCUS}`}
      >
        {index}
      </a>
      <span
        id={card}
        role="tooltip"
        className="pointer-events-none invisible absolute bottom-[calc(100%+6px)] left-1/2 z-20 flex w-64 max-w-[min(16rem,70vw)] -translate-x-1/2 translate-y-1 flex-col gap-1 rounded-overlay border-hairline border-border/60 bg-popover p-3 text-left font-sans opacity-0 shadow-popover transition-[opacity,translate,visibility] duration-120 ease-out group-focus-within/cite:visible group-focus-within/cite:translate-y-0 group-focus-within/cite:opacity-100 group-hover/cite:visible group-hover/cite:translate-y-0 group-hover/cite:opacity-100 group-hover/cite:delay-300 motion-reduce:translate-y-0 motion-reduce:transition-none"
      >
        <span className="flex min-w-0 items-center gap-1.5 text-meta text-subtle-foreground">
          <SourceMark source={source} className="size-4" />
          <span className="min-w-0 truncate">{sourceHost(source.url)}</span>
        </span>
        <span className="line-clamp-2 text-body font-medium text-foreground wrap-anywhere">{source.title}</span>
        {source.snippet && <span className="line-clamp-2 text-meta text-muted-foreground">{source.snippet}</span>}
      </span>
    </span>
  )
}

const STACK = 3

export function Sources({
  sources,
  defaultOpen = false,
  label = (count) => (count === 1 ? "1 source" : `${count} sources`),
  className,
}: {
  sources: readonly Source[]
  defaultOpen?: boolean
  label?: (count: number) => string
  className?: string
}) {
  const [open, setOpen] = useState(defaultOpen)
  const body = useId()
  if (!sources.length) return null
  return (
    <div className={cn("flex min-w-0 flex-col", className)}>
      <button
        type="button"
        className={cn(TOOL_ROW, "w-fit max-w-full")}
        aria-expanded={open}
        aria-controls={body}
        onClick={() => setOpen(!open)}
      >
        <span className="flex flex-none items-center" aria-hidden="true">
          {sources.slice(0, STACK).map((source, i) => (
            <SourceMark key={source.id} source={source} className={cn("outline-2 outline-panel", i > 0 && "-ml-1.5")} />
          ))}
        </span>
        <span className="min-w-0 truncate">{label(sources.length)}</span>
        <Chevron className={cn("text-subtle-foreground", open ? "" : "-rotate-90")} />
      </button>
      <Fold open={open}>
        <ol id={body} className="m-0 flex list-none flex-col gap-0.5 p-0 pt-1 pb-1.5">
          {sources.map((source, i) => (
            <li key={source.id} className="flex min-w-0">
              <a
                href={safe(source.url)}
                {...OUT}
                className={`group/source -mx-2 flex min-h-10 min-w-0 flex-1 items-center gap-2.5 rounded-item px-2 py-1.5 font-sans no-underline transition-colors duration-120 ease-out hover:bg-accent motion-reduce:transition-none touch:min-h-11 ${AI_FOCUS} focus-visible:-outline-offset-1`}
              >
                <span className="w-4.5 flex-none text-center text-meta text-subtle-foreground tabular-nums">
                  {i + 1}
                </span>
                <SourceMark source={source} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span
                    className="truncate text-body font-medium text-foreground"
                    data-tip={source.title}
                    data-tip-cut=""
                  >
                    {source.title}
                  </span>
                  <span className="truncate text-meta text-subtle-foreground">
                    {sourceHost(source.url)}
                    {source.date ? ` · ${source.date}` : ""}
                  </span>
                </span>
                <Icon
                  name="external"
                  className="-translate-x-1 text-subtle-foreground opacity-0 transition-[translate,opacity] duration-120 ease-out group-hover/source:translate-x-0 group-hover/source:opacity-100 group-focus-visible/source:translate-x-0 group-focus-visible/source:opacity-100 motion-reduce:translate-x-0 motion-reduce:transition-none"
                />
              </a>
            </li>
          ))}
        </ol>
      </Fold>
    </div>
  )
}
