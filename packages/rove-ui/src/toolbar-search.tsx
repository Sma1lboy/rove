import { IconSearch } from "@tabler/icons-react"
import { cn } from "./cn"
import { FIELD_FRAME, TOOLBAR_HEIGHT } from "./recipes"

export const SEARCH_WRAP = "relative flex items-center"
export const SEARCH_ICON =
  "pointer-events-none absolute left-2.5 block size-3.5 text-subtle-foreground w-narrow:left-3 w-narrow:size-4"
export const SEARCH_FIELD = `${FIELD_FRAME} w-full py-1.25 pl-7.5 font-sans w-narrow:rounded-[10px] w-narrow:bg-card/65 w-narrow:py-2 w-narrow:pl-9`
export const TOOLBAR_SEARCH_INPUT = `${SEARCH_FIELD} ${TOOLBAR_HEIGHT} pr-2.5 text-meta narrow:text-body`

export function ToolbarSearch(props: {
  label: string
  value: string
  onChange: (value: string) => void
  className?: string
}) {
  return (
    <div className={cn(SEARCH_WRAP, props.className)}>
      <IconSearch className={SEARCH_ICON} aria-hidden="true" />
      <input
        type="search"
        className={TOOLBAR_SEARCH_INPUT}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        placeholder={props.label}
        aria-label={props.label}
      />
    </div>
  )
}
