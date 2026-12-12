export function repoMatchRank(path: string, query: string): number {
  const q = query.trim().toLowerCase()
  const base = (path.split(/[\\/]/).filter(Boolean).pop() ?? path).toLowerCase()
  return base === q ? 0 : base.includes(q) ? 1 : 2
}
