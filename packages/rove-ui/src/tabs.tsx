import { TabsList, TabsPanel, Tabs as TabsRoot, TabsTab } from "@ui-sdk/react/tabs"
import type { ReactNode } from "react"
import { cn } from "./cn"
import { EASE_COLORS } from "./recipes"

export function Tabs<Id extends string>({
  tabs,
  value,
  onChange,
  boxed,
  full,
  className,
  label,
  children,
  panelClassName,
}: {
  tabs: readonly { id: Id; label: string }[]
  value: Id | null
  onChange: (id: Id) => void
  boxed?: boolean
  full?: boolean
  className?: string
  label?: string
  children?: ReactNode
  panelClassName?: string
}) {
  return (
    <TabsRoot
      value={value}
      onValueChange={(next) => next != null && next !== value && onChange(next as Id)}
      className="contents"
    >
      <TabsList
        aria-label={label}
        className={cn(
          full
            ? "flex w-full gap-1 rounded-lg bg-card p-1"
            : boxed
              ? "flex w-fit max-w-full flex-wrap gap-0.5 touch:gap-2 rounded-md border-hairline border-border bg-card p-0.5"
              : "flex max-w-full flex-wrap gap-1 touch:gap-2",
          className,
        )}
      >
        {tabs.map((tab) => (
          <TabsTab
            key={tab.id}
            value={tab.id}
            className={cn(
              EASE_COLORS,
              full
                ? "min-h-8 min-w-0 flex-1 truncate rounded-sm px-2 py-1.5 font-sans text-body font-medium touch:min-h-11"
                : "relative rounded-sm px-2.5 py-0.75 font-sans text-meta font-medium whitespace-nowrap touch:min-h-11 touch:min-w-11",
              "text-muted-foreground hover:text-foreground data-selected:text-foreground",
              "data-selected:bg-selected",
            )}
          >
            {tab.label}
          </TabsTab>
        ))}
      </TabsList>
      {children !== undefined &&
        tabs.map((tab) => (
          <TabsPanel
            key={tab.id}
            value={tab.id}
            className={cn("focus-visible:outline-1 focus-visible:outline-ring", panelClassName)}
          >
            {tab.id === value && children}
          </TabsPanel>
        ))}
    </TabsRoot>
  )
}
