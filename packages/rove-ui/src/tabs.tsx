import { TabsIndicator, TabsList, TabsPanel, Tabs as TabsRoot, TabsTab } from "@ui-sdk/react/tabs"
import type { ReactNode } from "react"
import { cn } from "./cn"
import { PRESS } from "./motion"
import { PICK, RAISED, THUMB, TRACK } from "./segmented"

const AT = "top-(--active-tab-top) left-(--active-tab-left) h-(--active-tab-height) w-(--active-tab-width)"

const LOOK = {
  plain: {
    list: "group/seg relative flex max-w-full flex-wrap gap-1 touch:gap-2",
    thumb: "bg-selected",
    tab: "min-h-7 px-3 py-1 text-meta touch:min-h-11 touch:min-w-11 data-selected:bg-selected not-data-selected:hover:bg-accent",
  },
  boxed: {
    list: `${TRACK} flex w-fit max-w-full flex-wrap gap-0.5 touch:gap-2`,
    thumb: RAISED,
    tab: "min-h-6.5 px-3 py-1 text-meta touch:min-h-11 touch:min-w-11 data-selected:bg-raised",
  },
  full: {
    list: `${TRACK} flex w-full gap-0.5`,
    thumb: RAISED,
    tab: "min-h-8.5 min-w-0 flex-1 truncate px-2 py-1.5 text-body touch:min-h-11 data-selected:bg-raised",
  },
} as const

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
  value: Id
  onChange: (id: Id) => void
  boxed?: boolean
  full?: boolean
  className?: string
  label?: string
  children?: ReactNode
  panelClassName?: string
}) {
  const look = LOOK[full ? "full" : boxed ? "boxed" : "plain"]
  return (
    <TabsRoot
      value={value}
      onValueChange={(next) => next != null && next !== value && onChange(next as Id)}
      className="contents"
    >
      <TabsList
        aria-label={label}
        className={cn(look.list, "[&:has(>[data-visible])>[data-selected]]:bg-transparent", className)}
      >
        <TabsIndicator className={cn(THUMB, look.thumb, AT)} />
        {tabs.map((tab) => (
          <TabsTab
            key={tab.id}
            value={tab.id}
            {...PRESS}
            className={cn(PICK, look.tab, "text-subtle-foreground hover:text-foreground data-selected:text-foreground")}
            data-tip={full ? tab.label : undefined}
            data-tip-cut={full ? "" : undefined}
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
            className={cn(
              "animate-fade-in motion-reduce:animate-none focus-visible:outline-1 focus-visible:outline-ring",
              panelClassName,
            )}
          >
            {tab.id === value && children}
          </TabsPanel>
        ))}
    </TabsRoot>
  )
}
