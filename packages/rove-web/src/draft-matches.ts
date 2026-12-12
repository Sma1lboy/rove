export type DraftMatch = { line: number; start: number; before: string; match: string; after: string }

export function draftMatches(draft: string, query: string, limit: number): DraftMatch[] {
  const hits: DraftMatch[] = []
  if (!query.trim()) return hits
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu")
  let offset = 0
  for (const [i, line] of draft.replace(/\r\n?/g, "\n").split("\n").entries()) {
    for (const match of line.matchAll(pattern)) {
      const start = match.index
      const end = start + match[0].length
      hits.push({
        start: offset + start,
        line: i + 1,
        before: start > 30 ? `…${line.slice(start - 30, start)}` : line.slice(0, start),
        match: match[0],
        after: line.length > end + 45 ? `${line.slice(end, end + 45)}…` : line.slice(end),
      })
      if (hits.length >= limit) return hits
    }
    offset += line.length + 1
  }
  return hits
}
