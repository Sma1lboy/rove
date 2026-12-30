import {
  ComboboxChip,
  ComboboxChipRemove,
  ComboboxChips,
  ComboboxContent,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemText,
  ComboboxList,
  ComboboxValue,
  Combobox as Root,
} from "@ui-sdk/react/combobox"
import { useState } from "react"
import { cn } from "../cn"
import { Icon } from "../icon"
import { EASE_COLORS, FIELD_EDGE } from "../recipes"
import { MATCH, POPUP, POPUP_ROW, TAG, TAGS_FRAME, TAGS_INPUT, TAG_REMOVE } from "./popup"

const SPLIT = /[,，\n\t]+/

export function TagsInput(props: {
  label: string
  value: readonly string[]
  onChange: (next: string[]) => void
  placeholder?: string
  suggestions?: readonly string[]
  max?: number
  check?: (tag: string) => boolean
  onType?: (text: string) => void
  invalid?: boolean
  disabled?: boolean
  name?: string
  className?: string
}) {
  const [query, setQuery] = useState("")
  const add = (text: string): boolean => {
    const fresh: string[] = []
    for (const part of text.split(SPLIT)) {
      const tag = part.trim()
      if (!tag || props.value.includes(tag) || fresh.includes(tag)) continue
      if (props.check && !props.check(tag)) return false
      fresh.push(tag)
    }
    const room = props.max === undefined ? fresh.length : Math.max(0, props.max - props.value.length)
    if (fresh.length) props.onChange([...props.value, ...fresh.slice(0, room)])
    return true
  }
  const left = (props.suggestions ?? []).filter((tag) => !props.value.includes(tag))
  return (
    <Root<string, true>
      multiple
      allowCustomValue
      autoHighlight={false}
      value={[...props.value]}
      onValueChange={(next) => {
        if (next.length < props.value.length) return props.onChange(next)
        const added = next.filter((tag) => !props.value.includes(tag))
        if (added.every((tag) => left.includes(tag))) return props.onChange(next)
        if (add(added.join(","))) setQuery("")
      }}
      query={query}
      onQueryChange={(next) => {
        setQuery(next)
        props.onType?.(next)
      }}
      maxSelected={props.max}
      disabled={props.disabled}
      name={props.name}
    >
      <ComboboxChips
        data-field-frame=""
        className={cn(
          TAGS_FRAME,
          FIELD_EDGE,
          EASE_COLORS,
          "has-data-disabled:opacity-50 has-data-disabled:hover:bg-control",
          props.invalid && "border-destructive!",
          props.className ?? "w-64 w-narrow:w-full",
        )}
      >
        <ComboboxValue>
          {(state) =>
            (state.value as string[]).map((tag) => (
              <ComboboxChip key={tag} value={tag} className={TAG}>
                <span className="truncate" data-tip={tag} data-tip-cut="">
                  {tag}
                </span>
                <ComboboxChipRemove aria-label={`Remove ${tag}`} className={TAG_REMOVE}>
                  <Icon name="close" size="xs" />
                </ComboboxChipRemove>
              </ComboboxChip>
            ))
          }
        </ComboboxValue>
        <ComboboxInput
          className={cn(TAGS_INPUT, props.disabled && props.value.length > 0 && "hidden")}
          placeholder={props.value.length ? undefined : (props.placeholder ?? "Add a tag")}
          aria-label={props.label}
          aria-invalid={props.invalid || undefined}
          spellCheck={false}
          onKeyDown={(e) => {
            if ((e.key !== "," && e.key !== "，") || e.nativeEvent.isComposing) return
            e.preventDefault()
            if (add(query)) setQuery("")
          }}
          onPaste={(e) => {
            const text = e.clipboardData.getData("text")
            if (!SPLIT.test(text)) return
            e.preventDefault()
            if (add(query + text)) setQuery("")
          }}
          onBlur={() => {
            if (query.trim() && add(query)) setQuery("")
          }}
        />
      </ComboboxChips>
      {left.length > 0 && (
        <ComboboxContent
          sideOffset={6}
          align="start"
          className={cn(
            POPUP,
            "p-0 max-h-[min(var(--available-height),260px)] w-(--anchor-width) min-w-48 max-w-[calc(100vw-16px)]",
          )}
        >
          <ComboboxList className="flex min-h-0 flex-col gap-0.5 overflow-x-hidden overflow-y-auto scrollbar-quiet p-edge-1 outline-none empty:hidden">
            {left.map((tag) => (
              <ComboboxItem key={tag} value={tag} label={tag} className={POPUP_ROW}>
                <ComboboxItemText className={cn("truncate", MATCH)} />
              </ComboboxItem>
            ))}
          </ComboboxList>
        </ComboboxContent>
      )}
    </Root>
  )
}
