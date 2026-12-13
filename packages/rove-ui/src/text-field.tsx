import { IconX } from "@tabler/icons-react"
import { type KeyboardEvent, type Ref, useRef } from "react"
import { Chevron } from "./chevron"
import { FIELD_EDGE, FORM_HEIGHT, TOOLBAR_HEIGHT } from "./recipes"

const SIDE = "grid flex-none place-items-center text-subtle-foreground hover:text-foreground"

export function ClearButton(props: { label: string; className?: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={props.label}
      className={`${SIDE} w-6 touch:w-9 ${props.className ?? ""}`}
      onMouseDown={(e) => e.preventDefault()}
      onClick={props.onClick}
    >
      <IconX className="size-3" stroke={2.5} aria-hidden="true" />
    </button>
  )
}

export function TextField(props: {
  toolbar?: boolean
  label: string
  value: string
  placeholder?: string
  clearLabel: string
  onChange: (next: string) => void
  onBlur: () => void
  onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => void
  onClear: () => void
  onOpen?: (box: DOMRect, target: HTMLElement) => void
  inputRef?: Ref<HTMLInputElement>
}) {
  const frame = useRef<HTMLDivElement>(null)
  const wasOpen = useRef(false)
  return (
    <div
      ref={frame}
      data-field-frame=""
      className={`flex w-56 min-w-0 items-stretch rounded-sm ${FIELD_EDGE} w-narrow:w-full ${props.toolbar ? TOOLBAR_HEIGHT : FORM_HEIGHT}`}
    >
      <input
        ref={props.inputRef}
        className="min-w-0 flex-1 border-0 bg-transparent py-1.5 pr-1 pl-2.5 font-sans text-meta text-foreground outline-none placeholder:text-subtle-foreground"
        value={props.value}
        spellCheck={false}
        autoComplete="off"
        placeholder={props.placeholder}
        aria-label={props.label}
        onChange={(e) => props.onChange(e.target.value)}
        onBlur={props.onBlur}
        onKeyDown={props.onKeyDown}
      />
      {props.value.length > 0 && <ClearButton label={props.clearLabel} className="last:mr-1" onClick={props.onClear} />}
      {props.onOpen && (
        <button
          type="button"
          aria-label={props.label}
          aria-haspopup="menu"
          className={`${SIDE} pr-2.5 pl-1 data-menu-open:text-foreground touch:pl-3`}
          onMouseDown={(e) => {
            e.preventDefault()
            wasOpen.current = e.currentTarget.hasAttribute("data-menu-open")
          }}
          onClick={(e) => {
            if (!wasOpen.current && frame.current)
              props.onOpen?.(frame.current.getBoundingClientRect(), e.currentTarget)
            wasOpen.current = false
          }}
        >
          <Chevron />
        </button>
      )}
    </div>
  )
}
