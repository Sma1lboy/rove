export const composing = (e: {
  readonly keyCode: number
  readonly nativeEvent: { readonly isComposing: boolean }
}): boolean => e.nativeEvent.isComposing || e.keyCode === 229

export function inlineEditKeyDown(
  e: {
    readonly key: string
    readonly keyCode: number
    readonly nativeEvent: { readonly isComposing: boolean }
    stopPropagation(): void
  },
  value: string,
  onCommit: (value: string) => void,
  onDone: () => void,
): void {
  if (composing(e)) return
  if (e.key === "Enter") {
    onCommit(value)
    onDone()
  } else if (e.key === "Escape") {
    e.stopPropagation()
    onDone()
  }
}
