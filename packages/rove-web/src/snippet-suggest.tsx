import { type ChangeEvent, type KeyboardEvent, type RefObject, useLayoutEffect, useRef, useState } from "react"
import { type Snippet, expandSnippet, matchSnippets, snippetToken, useSnippets } from "./snippets.ts"
import { Button } from "./ui/button.tsx"
import { SUGGEST_LIST, suggestRowClass } from "./ui/text.ts"

const firstLine = (text: string): string => text.split("\n", 1)[0] ?? ""

function SnippetList(props: {
  items: readonly Snippet[]
  at: number
  className: string
  onPick: (index: number) => void
}) {
  return (
    <ul className={`${SUGGEST_LIST} ${props.className}`}>
      {props.items.map((item, i) => (
        <li key={item.name}>
          <Button
            variant="row"
            tabIndex={-1}
            aria-pressed={i === props.at}
            className={suggestRowClass({ cursor: i === props.at, accent: false })}
            onMouseDown={(e) => {
              e.preventDefault()
              props.onPick(i)
            }}
          >
            <span className="text-accent">@{item.name}</span>
            <span className="text-muted"> {firstLine(item.text)}</span>
          </Button>
        </li>
      ))}
    </ul>
  )
}

export function useSnippetSuggest(o: {
  value: string
  onChange: (value: string) => void
  area: RefObject<HTMLTextAreaElement | null>
  listClassName?: string
  onEnter?: () => void
}) {
  const all = useSnippets()
  const [caret, setCaret] = useState(0)
  const [cursor, setCursor] = useState(0)
  const [closed, setClosed] = useState<number | null>(null)
  const landing = useRef<number | null>(null)
  const token = snippetToken(o.value, Math.min(caret, o.value.length))
  const items = token ? matchSnippets(all, token.query) : []
  const shown = token !== null && items.length > 0 && closed !== token.start
  const at = Math.min(cursor, Math.max(0, items.length - 1))

  useLayoutEffect(() => {
    const to = landing.current
    const field = o.area.current
    if (to === null || !field) return
    landing.current = null
    field.setSelectionRange(to, to)
    setCaret(to)
  })

  const pick = (index: number) => {
    const snippet = items[index]
    if (!token || !snippet) return
    const next = expandSnippet(o.value, token, snippet)
    landing.current = next.caret
    setCursor(0)
    o.onChange(next.text)
  }

  const key = (e: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (!shown || e.nativeEvent.isComposing) return false
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      setCursor(Math.max(0, Math.min(items.length - 1, at + (e.key === "ArrowDown" ? 1 : -1))))
    } else if ((e.key === "Tab" && !e.shiftKey) || (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey)) {
      pick(at)
    } else if (e.key === "Escape") {
      setClosed(token?.start ?? null)
      e.stopPropagation()
    } else return false
    e.preventDefault()
    return true
  }

  return {
    list: shown ? <SnippetList items={items} at={at} className={o.listClassName ?? ""} onPick={pick} /> : null,
    field: {
      onChange: (e: ChangeEvent<HTMLTextAreaElement>) => {
        setCaret(e.target.selectionStart)
        setCursor(0)
        o.onChange(e.target.value)
      },
      onSelect: (e: { currentTarget: HTMLTextAreaElement }) => setCaret(e.currentTarget.selectionStart),
      onKeyDown: (e: KeyboardEvent<HTMLTextAreaElement>) => {
        if (key(e) || !o.onEnter || e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return
        e.preventDefault()
        o.onEnter()
      },
    },
  }
}
