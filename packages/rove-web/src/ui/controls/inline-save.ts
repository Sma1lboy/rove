import { useRef } from "react"
import type { InlineCommit } from "../../terminal/composer/ime.ts"

export function useInlineSave(onCommit: InlineCommit) {
  const pending = useRef(false)
  const refused = useRef(false)
  const save: InlineCommit = (value) => {
    if (pending.current) return false
    const saved = onCommit(value)
    if (typeof saved === "boolean") return saved
    pending.current = true
    return saved.then((ok) => {
      pending.current = false
      refused.current = !ok
      return ok
    })
  }
  return { save, pending, refused }
}
