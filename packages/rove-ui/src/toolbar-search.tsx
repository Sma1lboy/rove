import { IconSearch } from "@tabler/icons-react"
import { cn } from "./cn"
import { FIELD_FRAME, TOOLBAR_HEIGHT } from "./recipes"
import { ClearButton } from "./text-field"

export const SEARCH_WRAP = "relative flex items-center"
export const SEARCH_ICON =
  "pointer-events-none absolute left-2.5 block size-3.5 text-subtle-foreground w-narrow:left-3 w-narrow:size-4"
export const SEARCH_FIELD = `${FIELD_FRAME} w-full py-1.25 pl-7.5 font-sans w-narrow:rounded-[10px] w-narrow:bg-card/65 w-narrow:py-2 w-narrow:pl-9`
export const TOOLBAR_SEARCH_INPUT = `${SEARCH_FIELD} ${TOOLBAR_HEIGHT} pr-2.5 text-meta narrow:text-body`

const NO_NATIVE_CLEAR = "[&::-webkit-search-cancel-button]:appearance-none"
const INPUT = `${SEARCH_FIELD} ${TOOLBAR_HEIGHT} pr-7 text-meta narrow:text-body ${NO_NATIVE_CLEAR}`

export function ToolbarSearch(props: {
  label: string
  clearLabel?: string
  value: string
  onChange: (value: string) => void
  className?: string
}) {
  return (
    <div className={cn(SEARCH_WRAP, props.className)}>
      <IconSearch className={SEARCH_ICON} aria-hidden="true" />
      <input
        type="search"
        className={INPUT}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        placeholder={props.label}
        aria-label={props.label}
      />
      {props.value !== "" && (
        <ClearButton
          label={props.clearLabel ?? "Clear"}
          className="absolute inset-y-0 right-1"
          onClick={() => props.onChange("")}
        />
      )}
    </div>
  )
}
