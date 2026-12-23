export const MC = "flex flex-col font-sans text-meta"
export const machineSection = (first: boolean): string =>
  `flex flex-col gap-1 ${first ? "pb-2.5" : "border-t-hairline border-border py-2.5"}`
export const MC_HEAD = "flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5"
export const MC_NAME = "min-w-0 text-foreground wrap-anywhere"
export const MC_NOTE = "m-0 text-muted-foreground wrap-anywhere"
export const MC_ACTIONS = "flex flex-wrap gap-x-3.5 gap-y-1 pt-0.5 whitespace-nowrap"
export const MC_GROUP = "mt-1.5 mb-0.5 text-subtle-foreground"
export const MC_ITEM = "flex min-w-0 items-baseline gap-2 pl-2"
export const MC_ITEM_TITLE = "min-w-0 flex-1 truncate text-left"
export const MC_ITEM_META = "min-w-0 max-w-[55%] flex-none truncate text-muted-foreground"
