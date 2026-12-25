import { useId, useState } from "react"
import { Chevron } from "../chevron"
import { cn } from "../cn"
import { HoverCard } from "../display/hover-card"
import { Icon } from "../icon"
import { Fold } from "../motion"
import { AI_FOCUS } from "./copy-button"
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

function sourceLetter(url: string): string {
  const parts = sourceHost(url).split(".")
  const second = parts.at(-2) ?? ""
  const name = second.length <= 3 && parts.length > 2 ? parts.at(-3) : second || parts[0]
  return [...(name ?? "")][0] ?? ""
}

const safe = (url: string): string | undefined => (/^https?:\/\//i.test(url) ? url : undefined)
const OUT = { target: "_blank", rel: "noreferrer noopener" } as const

export function SourceMark({ source, className }: { source: Source; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid size-4.5 flex-none place-items-center overflow-hidden rounded-full bg-control font-sans text-[10px] leading-none font-semibold text-muted-foreground uppercase",
        className,
      )}
    >
      {source.icon ? (
        <img src={source.icon} alt="" draggable={false} className="size-full object-cover" />
      ) : (
        sourceLetter(source.url)
      )}
    </span>
  )
}

const WORD_JOINER = "\u2060"

export function Citation({ index, source }: { index: number; source: Source }) {
  return (
    <>
      {WORD_JOINER}
      <HoverCard
        href={safe(source.url)}
        {...OUT}
        side="top"
        align="center"
        delay={300}
        className={`relative -top-px mr-px ml-0.5 rounded-control! bg-control px-1.5 py-0.5 font-sans text-[11px] leading-none font-medium! text-muted-foreground! no-underline! tabular-nums transition-colors duration-120 ease-out hover:bg-selected hover:text-foreground! data-open:bg-selected data-open:text-foreground! motion-reduce:transition-none ${AI_FOCUS}`}
        cardClassName="w-64! gap-1!"
        card={
          <>
            <span className="flex min-w-0 items-center gap-1 text-meta text-subtle-foreground">
              <SourceMark source={source} className="size-4!" />
              <span className="min-w-0 truncate">{sourceHost(source.url)}</span>
            </span>
            <span className="line-clamp-2 text-body font-medium text-foreground wrap-anywhere">{source.title}</span>
            {source.snippet && <span className="line-clamp-2 text-meta text-muted-foreground">{source.snippet}</span>}
          </>
        }
      >
        {index}
      </HoverCard>
    </>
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
            <SourceMark key={source.id} source={source} className={i > 0 ? "ml-0.5" : undefined} />
          ))}
        </span>
        <span className="min-w-0 truncate">{label(sources.length)}</span>
        <Chevron className={cn("text-subtle-foreground", open ? "" : "-rotate-90")} />
      </button>
      <Fold open={open} className="-mx-2">
        <ol id={body} className="m-0 flex list-none flex-col gap-0.5 px-2 pt-1 pb-2">
          {sources.map((source, i) => (
            <li key={source.id} className="flex min-w-0">
              <a
                href={safe(source.url)}
                {...OUT}
                className={`group/source -mx-2 flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded-item px-2 py-1 font-sans no-underline transition-colors duration-120 ease-out hover:bg-accent motion-reduce:transition-none touch:min-h-11 ${AI_FOCUS} focus-visible:-outline-offset-1!`}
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
