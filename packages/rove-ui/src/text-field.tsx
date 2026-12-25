import { type KeyboardEvent, type Ref, useRef } from "react"
import { Chevron } from "./chevron"
import { Icon } from "./icon"
import { EASE_COLORS, FIELD_EDGE, FORM_HEIGHT, TOOLBAR_HEIGHT } from "./recipes"

const SIDE =
  "grid flex-none cursor-pointer place-items-center rounded-control text-subtle-foreground transition-colors duration-120 ease-out hover:text-foreground motion-reduce:transition-none"

export function ClearButton(props: { label: string; className?: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={props.label}
      className={`${SIDE} w-5 animate-fade-in motion-reduce:animate-none touch:w-9 ${props.className ?? ""}`}
      onMouseDown={(e) => e.preventDefault()}
      onClick={props.onClick}
    >
      <Icon name="close" size="xs" />
    </button>
  )
}

export function TextField(props: {
  toolbar?: boolean
  invalid?: boolean
  disabled?: boolean
  label: string
  value: string
  placeholder?: string
  clearLabel: string
  openLabel?: string
  className?: string
  onChange: (next: string) => void
  onBlur?: () => void
  onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void
  onClear?: () => void
  onOpen?: (box: DOMRect, target: HTMLElement) => void
  inputRef?: Ref<HTMLInputElement>
}) {
  const frame = useRef<HTMLDivElement>(null)
  return (
    <div
      ref={frame}
      data-field-frame=""
      className={`flex min-w-0 items-stretch rounded-control ${FIELD_EDGE} ${EASE_COLORS} ${props.toolbar ? TOOLBAR_HEIGHT : FORM_HEIGHT} ${props.invalid ? "border-destructive!" : ""} ${props.disabled ? "opacity-50 hover:bg-control!" : ""} ${props.className ?? "w-56 w-narrow:w-full"}`}
    >
      <input
        ref={props.inputRef}
        size={17}
        className="min-w-0 flex-1 border-0 bg-transparent py-1 pr-1 pl-3 font-sans text-meta text-foreground outline-none placeholder:text-subtle-foreground"
        value={props.value}
        disabled={props.disabled}
        spellCheck={false}
        autoComplete="off"
        placeholder={props.placeholder}
        aria-label={props.label}
        aria-invalid={props.invalid || undefined}
        onChange={(e) => props.onChange(e.target.value)}
        onBlur={props.onBlur}
        onKeyDown={props.onKeyDown}
      />
      {props.value.length > 0 && !props.disabled && (
        <ClearButton
          label={props.clearLabel}
          className="last:mr-2"
          onClick={props.onClear ?? (() => props.onChange(""))}
        />
      )}
      {props.onOpen && !props.disabled && (
        <button
          type="button"
          aria-label={props.openLabel ?? props.label}
          aria-haspopup="menu"
          className={`${SIDE} pr-3 pl-2 data-menu-open:text-foreground touch:pl-3`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => frame.current && props.onOpen?.(frame.current.getBoundingClientRect(), e.currentTarget)}
        >
          <Chevron />
        </button>
      )}
    </div>
  )
}
