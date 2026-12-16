const folderName = (path: string) => (path.split(/[\\/]/).filter(Boolean).pop() ?? path).toLowerCase()

export function repoMatches(path: string, query: string): boolean {
  const q = query.trim().toLowerCase()
  return /[\\/]/.test(q) ? path.toLowerCase().includes(q) : folderName(path).includes(q)
}

export function repoMatchRank(path: string, query: string): number {
  const q = query.trim().toLowerCase()
  const base = folderName(path)
  return base === q ? 0 : base.includes(q) ? 1 : 2
}
