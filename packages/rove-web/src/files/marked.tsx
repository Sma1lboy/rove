import { SEARCH_MARK } from "../ui/shell/search.ts"

export function Marked({ text, ranges }: { text: string; ranges: readonly (readonly [number, number])[] }) {
  const parts = []
  let at = 0
  for (const [from, to] of ranges) {
    if (to <= at || from >= text.length) continue
    const start = Math.max(at, from)
    if (start > at) parts.push(text.slice(at, start))
    parts.push(
      <mark key={start} className={SEARCH_MARK}>
        {text.slice(start, to)}
      </mark>,
    )
    at = to
  }
  return (
    <>
      {parts}
      {text.slice(at)}
    </>
  )
}

export const shiftRanges = (ranges: readonly (readonly [number, number])[], by: number): [number, number][] =>
  ranges.flatMap(([from, to]): [number, number][] => (to > by ? [[Math.max(0, from - by), to - by]] : []))
