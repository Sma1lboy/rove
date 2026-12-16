export function truncateEnd(s: string, max: number): string {
  if (max <= 0) return ""
  const points = [...s]
  if (points.length <= max) return s
  return `${points.slice(0, Math.max(0, max - 1)).join("")}…`
}

export function truncateEndCells(s: string, maxCells: number, cellsOf: (cp: number) => number): string {
  if (maxCells <= 0) return ""
  let total = 0
  for (const ch of s) total += cellsOf(ch.codePointAt(0) ?? 0)
  if (total <= maxCells) return s
  let used = 0
  let out = ""
  for (const ch of s) {
    const w = cellsOf(ch.codePointAt(0) ?? 0)
    if (used + w > maxCells - 1) break
    used += w
    out += ch
  }
  return `${out}…`
}

export function truncateStart(s: string, max: number): string {
  if (max <= 0) return ""
  const points = [...s]
  if (points.length <= max) return s
  return `…${points.slice(points.length - Math.max(0, max - 1)).join("")}`
}

export function truncateStartCells(s: string, maxCells: number, cellsOf: (cp: number) => number): string {
  if (maxCells <= 0) return ""
  const points = [...s]
  let total = 0
  for (const ch of points) total += cellsOf(ch.codePointAt(0) ?? 0)
  if (total <= maxCells) return s
  let used = 0
  let out = ""
  for (let i = points.length - 1; i >= 0; i--) {
    const ch = points[i] as string
    const w = cellsOf(ch.codePointAt(0) ?? 0)
    if (used + w > maxCells - 1) break
    used += w
    out = ch + out
  }
  return `…${out}`
}
