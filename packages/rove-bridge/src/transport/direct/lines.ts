const CHUNK_CHARS = 16 * 1024
export const LINE_MAX = 8 * 1024 * 1024

export function* pieces(text: string): Generator<string> {
  let at = 0
  do {
    let end = Math.min(at + CHUNK_CHARS, text.length)
    if (end < text.length && (text.charCodeAt(end - 1) & 0xfc00) === 0xd800) end++
    yield (end < text.length ? "+" : "=") + text.slice(at, end)
    at = end
  } while (at < text.length)
}

export function joiner(max: number, whole: (text: string) => void): (piece: string) => boolean {
  let parts: string[] = []
  let size = 0
  return (piece) => {
    const more = piece.startsWith("+")
    if (!more && !piece.startsWith("=")) return false
    size += piece.length - 1
    if (size > max) return false
    parts.push(piece.slice(1))
    if (more) return true
    const text = parts.length === 1 ? (parts[0] as string) : parts.join("")
    parts = []
    size = 0
    whole(text)
    return true
  }
}
