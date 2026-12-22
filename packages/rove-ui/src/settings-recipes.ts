export const SETTINGS_GROUP = "flex flex-col"
export const SETTINGS_SAMPLE = "mt-1.5 flex min-w-0"
export const SETTINGS_GROUP_LABEL =
  "m-0 pb-1.5 font-sans text-meta font-medium normal-nums text-muted-foreground w-narrow:px-4"
export const SETTINGS_GROUP_HINT =
  "m-0 pb-2 text-meta text-subtle-foreground w-narrow:order-last w-narrow:px-4 w-narrow:pt-1.5 w-narrow:pb-0"
export const SETTINGS_ROWS =
  "flex flex-col border-t-hairline border-t-border [&>*]:border-b-hairline [&>*]:border-b-border [&>*:last-child]:border-b-0 w-narrow:overflow-hidden w-narrow:rounded-lg w-narrow:border-t-0 w-narrow:bg-card w-narrow:[&>*]:px-4 w-narrow:[&>*]:relative w-narrow:[&>*]:border-b-0 w-narrow:[&>*+*]:before:pointer-events-none w-narrow:[&>*+*]:before:absolute w-narrow:[&>*+*]:before:top-0 w-narrow:[&>*+*]:before:right-0 w-narrow:[&>*+*]:before:left-4 w-narrow:[&>*+*]:before:border-t-hairline w-narrow:[&>*+*]:before:border-t-border"
const ROW_GRID =
  "w-narrow:grid w-narrow:grid-cols-[minmax(0,1fr)_auto] w-narrow:items-center w-narrow:gap-x-3 w-narrow:gap-y-0.5"
export const SETTINGS_ROW = `flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3 w-narrow:min-h-11 ${ROW_GRID}`
export const SETTINGS_ROW_INLINE = `flex items-center justify-between gap-x-6 py-3 ${ROW_GRID}`
export const ROW_NAME =
  "w-narrow:col-start-1 w-narrow:row-start-1 w-narrow:line-clamp-2 w-narrow:has-data-full:line-clamp-none"
export const ROW_UNDER = "w-narrow:col-span-2"
export const SETTINGS_ROW_STACK = "flex flex-col gap-3 py-3"
export const SETTINGS_TEXT = "flex min-w-48 flex-1 flex-col gap-0.5 w-narrow:contents"
export const SETTINGS_NAME = "text-body text-foreground w-narrow:text-title"
export const SETTINGS_NOTE = "text-meta text-muted-foreground [&_a]:text-primary"
export const SETTINGS_CONTROL =
  "flex max-w-full min-w-0 flex-none items-center justify-end gap-2 [&>button:not([role])]:min-h-8 touch:[&>button:not([role])]:min-h-11 w-narrow:col-start-2 w-narrow:row-start-1 w-narrow:max-w-[55vw]"
export const SETTINGS_VALUE =
  "max-w-90 min-w-0 truncate font-mono text-meta text-muted-foreground [overflow-wrap:anywhere]"
export const SETTINGS_FLASH =
  "data-[setting-flash=true]:-mx-2 data-[setting-flash=true]:rounded-sm data-[setting-flash=true]:border-b-transparent data-[setting-flash=true]:bg-primary-soft data-[setting-flash=true]:px-2 w-narrow:data-[setting-flash=true]:mx-0 w-narrow:data-[setting-flash=true]:rounded-none w-narrow:data-[setting-flash=true]:px-4"
