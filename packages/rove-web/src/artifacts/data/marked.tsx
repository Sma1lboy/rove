import type { ReactNode } from "react"
import { SEARCH_MARK } from "../../ui/shell/search.ts"

export function Marked({ text, query }: { text: string; query: string }): ReactNode {
  const wanted = query.trim().toLowerCase()
  const lower = wanted === "" ? "" : text.toLowerCase()
  if (wanted === "" || lower.length !== text.length || !lower.includes(wanted)) return text
  const out: ReactNode[] = []
  let from = 0
  for (let at = lower.indexOf(wanted); at >= 0; at = lower.indexOf(wanted, from)) {
    if (at > from) out.push(text.slice(from, at))
    from = at + wanted.length
    out.push(
      <mark key={at} className={SEARCH_MARK}>
        {text.slice(at, from)}
      </mark>,
    )
  }
  out.push(text.slice(from))
  return out
}
