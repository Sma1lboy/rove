export function matchBranch(name: string, query: string): "substring" | "segments" | null {
  const q = query.trim().toLowerCase()
  const lower = name.toLowerCase()
  if (lower.includes(q)) return "substring"
  if (!q.includes("/")) return null
  const parts = q.split("/")
  let next = 0
  for (const segment of lower.split("/")) {
    if (next < parts.length && segment.startsWith(parts[next] ?? "")) next++
  }
  return next === parts.length ? "segments" : null
}

export function filterBranches(all: readonly string[], query: string): readonly string[] {
  if (!query.trim()) return all
  const substring: string[] = []
  const segments: string[] = []
  for (const name of all) {
    const match = matchBranch(name, query)
    if (match === "substring") substring.push(name)
    else if (match === "segments") segments.push(name)
  }
  return [...substring, ...segments]
}
