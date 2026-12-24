import type { ComponentProps } from "react"
import { ToolbarSearch } from "../ui/controls/toolbar-search.tsx"
import { ts } from "./settings-copy.ts"

export function SettingsSearchField(props: {
  inputRef: ComponentProps<"input">["ref"]
  query: string
  onChange: (next: string) => void
  onKeyDown?: ComponentProps<"input">["onKeyDown"]
}) {
  return (
    <ToolbarSearch
      ref={props.inputRef}
      size="form"
      type="text"
      role="searchbox"
      label={ts("search.placeholder").replace(/…$/, "")}
      value={props.query}
      spellCheck={false}
      autoComplete="off"
      data-settings-search
      onChange={props.onChange}
      onKeyDown={props.onKeyDown}
    />
  )
}
