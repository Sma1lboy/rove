import { useRef } from "react"
import type { InlineCommit, InlineCommitResult } from "../../terminal/composer/ime.ts"

export function useInlineSave(onCommit: InlineCommit) {
  const pending = useRef(false)
  const refused = useRef(false)
  const save = (value: string): boolean | Promise<boolean> => {
    if (pending.current) return false
    const result: InlineCommitResult = onCommit(value)
    if (typeof result === "object") {
      pending.current = true
      return result.then(
        (ok) => {
          pending.current = false
          refused.current = ok === false
          return ok !== false
        },
        () => {
          pending.current = false
          refused.current = true
          return false
        },
      )
    }
    const ok = result !== false
    refused.current = !ok
    return ok
  }
  return { save, pending, refused }
}
