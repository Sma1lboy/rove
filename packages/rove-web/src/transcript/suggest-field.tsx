import { INPUT } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { useEffect, useRef, useState } from "react"
import { useHeldEnter } from "../keys/held-enter.ts"
import { composing } from "../terminal/composer/ime.ts"
import { SUGGEST_LIST, suggestRowClass } from "../ui/controls/text.ts"

export interface Suggestion {
  readonly key: string
  readonly text: string
  readonly dim?: string
  readonly accent?: boolean
}

export function focusField(name: string): void {
  document.querySelector<HTMLElement>(`.dialog [data-field="${name}"]:not([hidden] *)`)?.focus()
}

export function SuggestField(props: {
  field: string
  value: string
  onChange: (value: string) => void
  items: readonly Suggestion[]
  open: boolean
  waiting?: boolean
  onPick: (index: number) => void
  onComplete?: (index: number) => boolean
  onCursor?: (index: number) => void
  onEnter?: () => void
  placeholder?: string
  autoFocus?: boolean
  onEnterRow?: (index: number) => void
}) {
  const [cursor, setCursor] = useState(0)
  const shown = props.open && props.items.length > 0
  const at = Math.min(cursor, Math.max(0, props.items.length - 1))
  const active = useRef<HTMLLIElement>(null)
  const { onCursor } = props
  useEffect(() => onCursor?.(at), [at, onCursor])
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-scroll when the cursor or the list moves
  useEffect(() => {
    active.current?.scrollIntoView({ block: "nearest" })
  }, [at, props.items])

  const enter = useHeldEnter(props.value, props.waiting === true, (_, held) => {
    if (!shown) return props.onEnter?.()
    ;(props.onEnterRow ?? props.onPick)(held ? 0 : at)
    setCursor(0)
  })
  const key = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (composing(e)) return
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!shown) return
      e.preventDefault()
      setCursor(Math.max(0, Math.min(props.items.length - 1, at + (e.key === "ArrowDown" ? 1 : -1))))
    } else if (e.key === "Tab" && !e.shiftKey && shown && props.onComplete?.(at)) {
      e.preventDefault()
      setCursor(0)
    } else if (e.key === "Enter" && !e.ctrlKey && !e.metaKey) {
      e.preventDefault()
      enter()
    }
  }

  return (
    <div className="relative">
      <input
        className={INPUT}
        data-field={props.field}
        spellCheck={false}
        autoComplete="off"
        // biome-ignore lint/a11y/noAutofocus: the dialog's first field
        autoFocus={props.autoFocus}
        placeholder={props.placeholder}
        value={props.value}
        onChange={(e) => {
          setCursor(0)
          props.onChange(e.target.value.replace(/[\r\n]+/g, ""))
        }}
        onKeyDown={key}
      />
      {shown && (
        <ul className={SUGGEST_LIST}>
          {props.items.map((item, i) => (
            <li key={item.key} ref={i === at ? active : undefined}>
              <button
                type="button"
                tabIndex={-1}
                aria-pressed={i === at}
                className={suggestRowClass({ cursor: i === at, accent: !!item.accent })}
                onMouseDown={(e) => {
                  e.preventDefault()
                  props.onPick(i)
                }}
              >
                <span>{item.text}</span>
                {item.dim && <span className="text-muted-foreground"> {item.dim}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
