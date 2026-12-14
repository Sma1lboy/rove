import { IconSearch, IconX } from "@tabler/icons-react"
import { Input, InputClear, InputGroup } from "@ui-sdk/react/input"
import type { ComponentProps } from "react"
import { cn } from "./cn"
import { FIELD_FRAME, FORM_HEIGHT, TOOLBAR_HEIGHT } from "./recipes"

const SEARCH_WRAP = "relative flex items-center"
const SEARCH_ICON =
  "pointer-events-none absolute left-2.5 block size-3.5 text-subtle-foreground w-narrow:left-3 w-narrow:size-4"
const SEARCH_FIELD = `${FIELD_FRAME} w-full py-1.25 pl-7.5 font-sans w-narrow:rounded-[10px] w-narrow:bg-card/65 w-narrow:py-2 w-narrow:pl-9`
const CLEAR =
  "absolute inset-y-0 right-1 grid w-6 flex-none place-items-center text-subtle-foreground hover:text-foreground touch:w-9"

const NO_NATIVE_CLEAR = "[&::-webkit-search-cancel-button]:appearance-none"
const SIZE = {
  toolbar: `${TOOLBAR_HEIGHT} pr-7 text-meta narrow:text-body`,
  form: `${FORM_HEIGHT} pr-7 text-body w-narrow:pr-9`,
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
      <IconSearch className={SEARCH_ICON} aria-hidden="true" />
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
        <IconX className="size-3" stroke={2.5} aria-hidden="true" />
      </InputClear>
    </InputGroup>
  )
}
