import type { ReactNode } from "react"
import { cn } from "../cn"
import { Icon, type IconName } from "../icon"
import { AI_FOCUS } from "./copy-button"

export interface Suggestion {
  readonly id: string
  readonly text: string
  readonly icon?: IconName
  readonly note?: string
}

const STEP_MS = 40
const EASE =
  "transition-[color,background-color,scale] duration-120 ease-out active:scale-97 motion-reduce:transition-none motion-reduce:active:scale-none"
const ARRIVE = "motion-safe:animate-rise-in motion-safe:[animation-fill-mode:backwards]!"
const CHIP = `inline-flex min-h-8 max-w-full flex-none cursor-pointer items-center gap-1 rounded-control border-none bg-control px-3 py-1 text-left font-sans text-meta font-medium text-muted-foreground hover:bg-selected hover:text-foreground touch:min-h-11 ${EASE} ${AI_FOCUS}`
const ROW = `group/pick flex min-h-9 w-full min-w-0 cursor-pointer items-center gap-2 rounded-item border-none bg-transparent px-3 py-1 text-left font-sans text-body text-muted-foreground hover:bg-accent hover:text-foreground touch:min-h-11 ${EASE} active:scale-99 ${AI_FOCUS} focus-visible:-outline-offset-1!`
const CARD = `flex min-w-0 cursor-pointer flex-col items-start gap-2 rounded-overlay border-none bg-control p-3 text-left font-sans hover:bg-selected ${EASE} active:scale-98 ${AI_FOCUS}`
const TWO_LINES = "line-clamp-2 min-w-0 wrap-anywhere"

export function PromptSuggestions({
  items,
  onPick,
  layout = "chips",
  scroll = false,
  label = "Suggestions",
  disabled = false,
  className,
}: {
  items: readonly Suggestion[]
  onPick: (item: Suggestion) => void
  layout?: "chips" | "rows" | "grid"
  scroll?: boolean
  label?: string
  disabled?: boolean
  className?: string
}) {
  if (!items.length) return null
  const each = (item: Suggestion, i: number, look: string, body: ReactNode) => (
    <li key={item.id} className={layout === "chips" ? "flex max-w-full flex-none" : "flex min-w-0"}>
      <button
        type="button"
        title={item.text}
        disabled={disabled}
        className={cn(look, ARRIVE, "disabled:cursor-default disabled:opacity-50")}
        style={{ animationDelay: `${Math.min(i, 8) * STEP_MS}ms` }}
        onClick={() => onPick(item)}
      >
        {body}
      </button>
    </li>
  )
  return (
    <ul
      aria-label={label}
      className={cn(
        "m-0 min-w-0 list-none p-0",
        layout === "chips" &&
          (scroll
            ? "scrollbar-none -mx-4 flex gap-2 overflow-x-auto px-4 py-1 mask-[linear-gradient(to_right,transparent,black_16px,black_calc(100%-16px),transparent)] [&::-webkit-scrollbar]:hidden"
            : "flex flex-wrap gap-2"),
        layout === "rows" && "flex flex-col gap-0.5",
        layout === "grid" && "grid grid-cols-2 gap-2 w-narrow:grid-cols-1",
        className,
      )}
    >
      {items.map((item, i) =>
        layout === "chips"
          ? each(
              item,
              i,
              CHIP,
              <>
                {item.icon && <Icon name={item.icon} />}
                <span className={scroll ? "whitespace-nowrap" : TWO_LINES} data-tip={item.text} data-tip-cut="">
                  {item.text}
                </span>
              </>,
            )
          : layout === "rows"
            ? each(
                item,
                i,
                ROW,
                <>
                  {item.icon && <Icon name={item.icon} className="text-subtle-foreground" />}
                  <span className={cn(TWO_LINES, "flex-1")} data-tip={item.text} data-tip-cut="">
                    {item.text}
                  </span>
                  <Icon
                    name="arrow-right"
                    className="-translate-x-1 opacity-0 transition-[translate,opacity] duration-120 ease-out group-hover/pick:translate-x-0 group-hover/pick:opacity-100 group-focus-visible/pick:translate-x-0 group-focus-visible/pick:opacity-100 motion-reduce:translate-x-0 motion-reduce:transition-none touch:hidden"
                  />
                </>,
              )
            : each(
                item,
                i,
                cn(CARD, "w-full"),
                <>
                  {item.icon && <Icon name={item.icon} size="md" className="text-subtle-foreground" />}
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span
                      className={cn(TWO_LINES, "text-body font-medium text-foreground")}
                      data-tip={item.text}
                      data-tip-cut=""
                    >
                      {item.text}
                    </span>
                    {item.note && (
                      <span
                        className={cn(TWO_LINES, "text-meta text-subtle-foreground")}
                        data-tip={item.note}
                        data-tip-cut=""
                      >
                        {item.note}
                      </span>
                    )}
                  </span>
                </>,
              ),
      )}
    </ul>
  )
}
