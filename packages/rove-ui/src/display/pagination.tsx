import { useLayoutEffect, useRef, useState } from "react"
import { cn } from "../cn"
import { Mark } from "../glyph"
import { Icon } from "../icon"
import { iconButton } from "../recipes"

const FOCUS = "focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-ring"
const PAGE =
  "relative grid h-7 min-w-7 flex-none cursor-pointer place-items-center rounded-control px-2 font-sans text-meta leading-none font-medium tabular-nums transition-[color,background-color,scale] duration-120 ease-out active:scale-92 motion-reduce:transition-none motion-reduce:active:scale-none touch:h-10 touch:min-w-10"

export function pageList(page: number, pages: number, around = 1): (number | "gap")[] {
  const keep = new Set([1, pages])
  const from = Math.max(2, Math.min(page - around, pages - 2 - around * 2))
  const to = Math.min(pages - 1, Math.max(page + around, 3 + around * 2))
  for (let p = from; p <= to; p++) keep.add(p)
  const list = [...keep].filter((p) => p >= 1 && p <= pages).sort((a, b) => a - b)
  return list.flatMap((p, i) => {
    const before = list[i - 1]
    if (before === undefined || p - before === 1) return [p]
    return p - before === 2 ? [p - 1, p] : ["gap" as const, p]
  })
}

export function Pagination({
  page,
  pages,
  onPage,
  label = "Pages",
  around = 1,
  compact,
  className,
}: {
  page: number
  pages: number
  onPage: (page: number) => void
  label?: string
  around?: number
  compact?: boolean
  className?: string
}) {
  const list = useRef<HTMLOListElement>(null)
  const [thumb, setThumb] = useState<{ left: number; width: number; moved: boolean }>()
  const shown = pageList(page, pages, around)
  useLayoutEffect(() => {
    const at = list.current?.querySelector<HTMLElement>("[aria-current=page]")
    setThumb((was) =>
      !at
        ? undefined
        : was?.left === at.offsetLeft && was.width === at.offsetWidth
          ? was
          : { left: at.offsetLeft, width: at.offsetWidth, moved: was !== undefined },
    )
  })
  const step = (to: number, name: string, icon: "chevron-left" | "chevron-right") => (
    <button
      type="button"
      aria-label={name}
      disabled={to < 1 || to > pages}
      className={cn(iconButton({ small: true }), FOCUS)}
      onClick={() => onPage(to)}
    >
      <Icon name={icon} />
    </button>
  )
  return (
    <nav aria-label={label} className={cn("inline-flex max-w-full items-center gap-1 font-sans", className)}>
      {step(page - 1, "Previous page", "chevron-left")}
      <ol
        ref={list}
        className={cn("relative m-0 list-none items-center gap-0.5 p-0", compact ? "hidden" : "flex w-narrow:hidden")}
      >
        {thumb && (
          <li
            aria-hidden="true"
            style={{ left: thumb.left, width: thumb.width }}
            className={cn(
              "pointer-events-none absolute inset-y-0 rounded-control bg-selected motion-reduce:transition-none",
              thumb.moved && "transition-[left,width] duration-180 ease-snap",
            )}
          />
        )}
        {shown.map((p, i) =>
          p === "gap" ? (
            <li
              key={i < shown.length / 2 ? "gap-start" : "gap-end"}
              aria-hidden="true"
              className="grid h-7 min-w-5 place-items-center text-subtle-foreground"
            >
              <Mark is="more" />
            </li>
          ) : (
            <li key={p} className="grid">
              <button
                type="button"
                aria-label={`Page ${p}`}
                aria-current={p === page ? "page" : undefined}
                className={cn(
                  PAGE,
                  FOCUS,
                  p === page
                    ? cn("font-semibold text-foreground", !thumb && "bg-selected")
                    : "text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
                onClick={() => p !== page && onPage(p)}
              >
                {p}
              </button>
            </li>
          ),
        )}
      </ol>
      <span
        aria-live="polite"
        className={cn(
          "px-2 text-meta font-medium text-muted-foreground tabular-nums",
          compact ? "" : "hidden w-narrow:inline",
        )}
      >
        <span className="text-foreground">{page}</span> of {pages}
      </span>
      {step(page + 1, "Next page", "chevron-right")}
    </nav>
  )
}
