export const searchWords = (query: string): readonly string[] => [
  ...new Set(query.toLowerCase().split(/\s+/).filter(Boolean)),
]

const flat = (text: string): string => text.replace(/\s+/g, " ").trim()

export function markWords(text: string, query: string): readonly string[] {
  const low = text.toLowerCase()
  if (low.length !== text.length) return [text]
  const phrase = flat(query).toLowerCase()
  const wanted = low.includes(phrase) ? [phrase] : [...searchWords(query)].sort((a, b) => b.length - a.length)
  const parts: string[] = []
  let from = 0
  for (let at = 0; at < text.length; ) {
    const word = wanted.find((w) => w && low.startsWith(w, at))
    if (!word) {
      at++
      continue
    }
    parts.push(text.slice(from, at), text.slice(at, at + word.length))
    at += word.length
    from = at
  }
  return [...parts, text.slice(from)]
}

const PHRASE_RADIUS = 60
const WORD_RADIUS = 30

function nearest(low: string, word: string, to: number): number {
  const before = low.lastIndexOf(word, to)
  const after = low.indexOf(word, to)
  if (before < 0) return after
  return after < 0 || to - before <= after - to ? before : after
}

function around(text: string, spots: readonly (readonly [number, number])[], radius: number): string {
  const cuts: [number, number][] = []
  for (const [at, length] of [...spots].sort((a, b) => a[0] - b[0])) {
    const start = Math.max(0, at - radius)
    const end = Math.min(text.length, at + length + radius)
    const last = cuts.at(-1)
    if (last && start <= last[1]) last[1] = Math.max(last[1], end)
    else cuts.push([start, end])
  }
  const lead = (cuts[0]?.[0] ?? 0) > 0 ? "…" : ""
  const tail = (cuts.at(-1)?.[1] ?? text.length) < text.length ? "…" : ""
  return `${lead}${cuts.map(([start, end]) => text.slice(start, end).trim()).join(" … ")}${tail}`
}

export interface Snippet {
  readonly text: string
  readonly exact: boolean
}

export function snippetOf(text: string, query: string): Snippet | null {
  const shown = flat(text)
  const low = shown.toLowerCase()
  const phrase = flat(query).toLowerCase()
  const at = low.indexOf(phrase)
  if (at >= 0) return { text: around(shown, [[at, phrase.length]], PHRASE_RADIUS), exact: true }
  const words = [...searchWords(query)].sort((a, b) => b.length - a.length)
  const [longest = "", ...rest] = words
  if (rest.length === 0 || !words.every((word) => low.includes(word))) return null
  let best: (readonly [number, number])[] = []
  let span = Number.POSITIVE_INFINITY
  for (let from = low.indexOf(longest); from >= 0; from = low.indexOf(longest, from + longest.length)) {
    const spots = [longest, ...rest].map((word) => [nearest(low, word, from), word.length] as const)
    const starts = spots.map(([start]) => start)
    const width = Math.max(...starts) - Math.min(...starts)
    if (width >= span) continue
    span = width
    best = spots
  }
  return { text: around(shown, best, WORD_RADIUS), exact: false }
}
