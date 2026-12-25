export const SETTINGS_GROUP = "flex flex-col"
export const SETTINGS_SAMPLE = "mt-2 flex min-w-0"
export const SETTINGS_GROUP_LABEL = "m-0 px-4 pb-2 font-sans text-meta font-medium normal-nums text-subtle-foreground"
export const SETTINGS_GROUP_FOOT = "order-last m-0 px-4 pt-2 text-meta leading-body text-subtle-foreground"
export const SETTINGS_GROUP_HINT =
  "m-0 px-4 pb-2 text-meta leading-body text-subtle-foreground w-narrow:order-last w-narrow:pt-2 w-narrow:pb-0"
const RULES =
  "[&>*]:relative [&>*+*]:before:pointer-events-none [&>*+*]:before:absolute [&>*+*]:before:top-0 [&>*+*]:before:right-4 [&>*+*]:before:left-4 [&>*+*]:before:border-t-hairline [&>*+*]:before:border-t-border/60 w-narrow:[&>*+*]:before:right-0"
export const SETTINGS_ROWS = `flex flex-col overflow-hidden rounded-panel outline-hairline outline-border/60 bg-panel [&>*]:px-4 [&>[data-setting-flash=true]]:rounded-none! [&>[data-setting-flash=true]]:shadow-none! ${RULES}`
const ROW_GRID =
  "w-narrow:grid w-narrow:grid-cols-[minmax(0,1fr)_auto] w-narrow:items-center w-narrow:gap-x-3 w-narrow:gap-y-0.5"
export const SETTINGS_ROW = `flex flex-wrap items-center justify-between gap-x-6 gap-y-2 min-h-12 py-3 ${ROW_GRID}`
export const SETTINGS_ROW_INLINE = `flex min-h-12 items-center justify-between gap-x-6 py-3 ${ROW_GRID}`
export const ROW_NAME =
  "w-narrow:col-start-1 w-narrow:row-start-1 w-narrow:line-clamp-2 w-narrow:has-data-full:line-clamp-none"
export const ROW_UNDER = "w-narrow:col-span-2"
export const SETTINGS_ROW_STACK = "flex flex-col gap-3 py-3"
export const SETTINGS_TEXT = "flex min-w-48 flex-1 flex-col gap-0.5 w-narrow:contents"
export const SETTINGS_NAME = "text-body font-medium text-foreground w-narrow:text-title"
export const SETTINGS_NOTE = "text-meta leading-body text-muted-foreground [&_a]:text-primary"
export const SETTINGS_CONTROL =
  "flex max-w-full min-w-0 flex-none items-center justify-end gap-2 [&>button:not([role])]:min-h-8 touch:[&>button:not([role])]:min-h-11 w-narrow:col-start-2 w-narrow:row-start-1 w-narrow:max-w-[55vw]"
export const SETTINGS_VALUE =
  "max-w-90 min-w-0 truncate font-mono text-meta text-muted-foreground [overflow-wrap:anywhere]"
export const SETTINGS_FLASH =
  "transition-[background-color,box-shadow] duration-180 motion-reduce:transition-none data-[setting-flash=true]:rounded-item data-[setting-flash=true]:bg-primary-soft data-[setting-flash=true]:shadow-[0_0_0_8px_var(--primary-soft)]"
