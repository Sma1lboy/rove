import { IconSearch } from "@tabler/icons-react"
import { cn } from "./cn.ts"
import { SETTINGS_SEARCH_ICON, SETTINGS_SEARCH_WRAP, TOOLBAR_SEARCH_INPUT } from "./settings.ts"

export function ToolbarSearch(props: {
  label: string
  value: string
  onChange: (value: string) => void
  className?: string
}) {
  return (
    <div className={cn(SETTINGS_SEARCH_WRAP, props.className)}>
      <IconSearch className={SETTINGS_SEARCH_ICON} aria-hidden="true" />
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
