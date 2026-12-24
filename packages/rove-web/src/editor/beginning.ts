export const LONG_CHARS = 48_000
export const FIRST_CHARS = 12_000

export function beginning(text: string): string {
  if (text.length < LONG_CHARS) return text
  return text.slice(0, text.lastIndexOf("\n", FIRST_CHARS) + 1) || text
}

export function afterFirstPaint(run: () => void): () => void {
  let later: ReturnType<typeof setTimeout> | undefined
  let frame = requestAnimationFrame(() => {
    frame = requestAnimationFrame(() => {
      later = setTimeout(run)
    })
  })
  return () => {
    cancelAnimationFrame(frame)
    clearTimeout(later)
  }
}
