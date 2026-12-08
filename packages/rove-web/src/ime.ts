export const composing = (e: {
  readonly keyCode: number
  readonly nativeEvent: { readonly isComposing: boolean }
}): boolean => e.nativeEvent.isComposing || e.keyCode === 229
