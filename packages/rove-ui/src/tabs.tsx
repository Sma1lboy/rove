import { cn } from "./cn"
import { EASE_COLORS } from "./recipes"

export function Tabs<Id extends string>({
  tabs,
  value,
  onChange,
  boxed,
  full,
  className,
}: {
  tabs: readonly { id: Id; label: string }[]
  value: Id
  onChange: (id: Id) => void
  boxed?: boolean
  full?: boolean
  className?: string
}) {
  return (
    <div
      className={cn(
        full
          ? "flex w-full gap-1 rounded-[10px] bg-card p-1"
          : boxed
            ? "flex w-fit max-w-full flex-wrap gap-0.5 rounded-md border-hairline border-border bg-card p-0.5"
            : "flex max-w-full flex-wrap gap-1",
        className,
      )}
      role="tablist"
    >
      {tabs.map((tab) => {
        const on = tab.id === value
        return (
          <button
            type="button"
            role="tab"
            key={tab.id}
            aria-selected={on}
            className={cn(
              EASE_COLORS,
              full
                ? "min-h-9 min-w-0 flex-1 truncate rounded-[7px] px-2 py-1.5 font-sans text-body font-medium"
                : "relative rounded-sm px-2.5 py-0.75 font-mono text-meta font-semibold whitespace-nowrap touch:after:absolute touch:after:content-[''] touch:after:-inset-x-0.5 touch:after:-top-2 touch:after:-bottom-1.5",
              on
                ? `${boxed || full ? "bg-selected" : "bg-secondary"} text-foreground group-focus-within/pane:text-primary`
                : "text-muted-foreground hover:text-foreground",
            )}
            onClick={() => onChange(tab.id)}
          >
            {tab.label}
          </button>
        )
      })}
    </div>
  )
}
