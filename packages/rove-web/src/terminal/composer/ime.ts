const COMPOSITION_GRACE_MS = 30
let compositionEndedAt = Number.NEGATIVE_INFINITY
let choosingIn: Pick<Element, "isConnected" | "ownerDocument"> | null = null

export function noteCompositionStart(field: typeof choosingIn): void {
  choosingIn = field
}

export function noteCompositionEnd(now = performance.now()): void {
  compositionEndedAt = now
  choosingIn = null
}

export const choosingWords = (now = performance.now()): boolean =>
  (choosingIn?.isConnected === true && choosingIn.ownerDocument.activeElement === choosingIn) ||
  now - compositionEndedAt <= COMPOSITION_GRACE_MS

export function resetCompositionEnd(): void {
  compositionEndedAt = Number.NEGATIVE_INFINITY
  choosingIn = null
}

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("compositionstart", (e) => noteCompositionStart(e.target as Element), true)
  window.addEventListener("compositionend", () => noteCompositionEnd(), true)
}

export const composing = (
  e: {
    readonly key?: string
    readonly keyCode: number
    readonly nativeEvent?: { readonly isComposing: boolean }
    readonly isComposing?: boolean
  },
  now = typeof performance !== "undefined" ? performance.now() : Date.now(),
): boolean => {
  if (e.nativeEvent?.isComposing || e.isComposing || e.keyCode === 229) return true
  return e.key === "Enter" && now - compositionEndedAt <= COMPOSITION_GRACE_MS
}

export type InlineCommitResult = void | boolean | Promise<void | boolean>

export type InlineCommit = (value: string) => InlineCommitResult

export function settleInlineCommit(result: InlineCommitResult, onDone: () => void): void {
  if (result === false) return
  if (typeof result === "object") {
    void result.then(
      (ok) => {
        if (ok !== false) onDone()
      },
      () => {},
    )
    return
  }
  onDone()
}

export function inlineEditKeyDown(
  e: {
    readonly key: string
    readonly keyCode: number
    readonly nativeEvent: { readonly isComposing: boolean }
    stopPropagation(): void
  },
  value: string,
  onCommit: InlineCommit,
  onDone: () => void,
): void {
  if (composing(e)) return
  if (e.key === "Enter") {
    settleInlineCommit(onCommit(value), onDone)
  } else if (e.key === "Escape") {
    e.stopPropagation()
    onDone()
  }
}
