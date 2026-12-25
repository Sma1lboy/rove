import { Input, InputClear, InputGroup } from "@ui-sdk/react/input"
import type { ComponentProps } from "react"
import { cn } from "./cn"
import { Icon } from "./icon"
import { EASE_COLORS, FIELD_FRAME, FORM_HEIGHT, TOOLBAR_HEIGHT } from "./recipes"

const SEARCH_WRAP = "relative flex items-center"
const SEARCH_ICON = "pointer-events-none absolute left-3 block text-subtle-foreground"
const SEARCH_FIELD = `${FIELD_FRAME} ${EASE_COLORS} w-full py-1 pl-8 font-sans w-narrow:bg-card/65 w-narrow:py-2 w-narrow:pl-9`
const CLEAR =
  "absolute inset-y-0 right-2 grid w-5 flex-none animate-fade-in cursor-pointer place-items-center text-subtle-foreground transition-colors duration-120 ease-out hover:text-foreground motion-reduce:animate-none motion-reduce:transition-none touch:w-9"

const NO_NATIVE_CLEAR = "[&::-webkit-search-cancel-button]:hidden"
const SIZE = {
  toolbar: `${TOOLBAR_HEIGHT} pr-8 text-meta narrow:text-body`,
  form: `${FORM_HEIGHT} pr-8 text-body w-narrow:pr-9`,
} as const

export function ToolbarSearch({
  label,
  clearLabel = "Clear",
  value,
  onChange,
  size = "toolbar",
  className,
  ...input
}: {
  label: string
  clearLabel?: string
  value: string
  onChange: (value: string) => void
  size?: keyof typeof SIZE
  className?: string
} & Omit<ComponentProps<"input">, "value" | "defaultValue" | "onChange" | "className" | "aria-label" | "size">) {
  return (
    <InputGroup className={cn(SEARCH_WRAP, className)}>
      <Icon name="search" narrow="md" className={SEARCH_ICON} />
      <Input
        type="search"
        className={`${SEARCH_FIELD} ${SIZE[size]} ${NO_NATIVE_CLEAR}`}
        value={value}
        onValueChange={onChange}
        placeholder={label}
        aria-label={label}
        {...input}
      />
      <InputClear aria-label={clearLabel} className={CLEAR} onMouseDown={(e) => e.preventDefault()}>
        <Icon name="close" size="xs" />
      </InputClear>
    </InputGroup>
  )
}
