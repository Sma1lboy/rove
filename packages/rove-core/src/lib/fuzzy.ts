function isSubsequence(q: string, h: string): boolean {
  let qi = 0
  for (let hi = 0; hi < h.length && qi < q.length; hi++) {
    if (h.charCodeAt(hi) === q.charCodeAt(qi)) qi++
  }
  return qi === q.length
}

export function fuzzyMatch(query: string, haystack: string): boolean {
  const h = haystack.toLowerCase()
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => isSubsequence(word, h))
}
