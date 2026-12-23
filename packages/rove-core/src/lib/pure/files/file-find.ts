export interface FileQuery {
  readonly text: string
  readonly line?: number
  readonly column?: number
}

export interface FileHit {
  readonly path: string
  readonly recent?: true
  readonly changed?: true
}

export interface RankOptions {
  readonly recent?: readonly string[]
  readonly changed?: Iterable<string>
  readonly limit?: number
}

const PLACE = /(?::(\d+)(?:-\d+|:(\d+))?|#L(\d+)(?:-L?\d+)?|:)$/
const BREAK = /[\s\-_./]/
const DEFAULT_LIMIT = 50
const RECENT_BONUS = 30
const CHANGED_BONUS = 9

export function parseFileQuery(raw: string): FileQuery {
  const typed = raw.trim().replace(/^\.\//, "")
  const place = PLACE.exec(typed)
  if (!place) return { text: typed }
  const line = Number(place[1] ?? place[3] ?? 0)
  const column = Number(place[2] ?? 0)
  return {
    text: typed.slice(0, place.index),
    ...(line > 0 ? { line } : {}),
    ...(line > 0 && column > 0 ? { column } : {}),
  }
}

const words = (query: string): string[] => query.toLowerCase().split(/\s+/).filter(Boolean)

function subsequence(word: string, text: string, from: number): number[] | null {
  const at: number[] = []
  let next = from
  for (const ch of word) {
    const hit = text.indexOf(ch, next)
    if (hit < 0) return null
    at.push(hit)
    next = hit + ch.length
  }
  return at
}

function scoreWord(word: string, path: string, base: number): number {
  const inName = path.indexOf(word, base)
  if (inName >= 0) {
    if (inName === base) {
      const end = base + word.length
      if (end === path.length) return 100
      return path[end] === "." ? 95 : 80
    }
    return BREAK.test(path[inName - 1] ?? "") ? 70 : 60
  }
  const inPath = path.indexOf(word)
  if (inPath >= 0) return inPath === 0 || path[inPath - 1] === "/" ? 50 : 40
  if (subsequence(word, path, base)) return 20
  return subsequence(word, path, 0) ? 5 : 0
}

export function rankFiles(files: readonly string[], query: string, opts: RankOptions = {}): FileHit[] {
  const limit = opts.limit ?? DEFAULT_LIMIT
  const recent = new Map((opts.recent ?? []).map((path, i) => [path, i]))
  const changed = new Set(opts.changed ?? [])
  const hit = (path: string): FileHit => ({
    path,
    ...(recent.has(path) ? { recent: true } : {}),
    ...(changed.has(path) ? { changed: true } : {}),
  })
  const typed = words(query)
  const elsewhere = [...recent.keys()].filter((path) => path.startsWith("/"))
  if (typed.length === 0) {
    const here = new Set([...files, ...elsewhere])
    return [...new Set([...recent.keys(), ...changed])]
      .filter((path) => here.has(path))
      .slice(0, limit)
      .map(hit)
  }
  const scored: { path: string; score: number }[] = []
  for (const path of elsewhere.length > 0 ? [...files, ...elsewhere] : files) {
    const lower = path.toLowerCase()
    const base = lower.lastIndexOf("/") + 1
    let sum = 0
    for (const word of typed) {
      const score = scoreWord(word, lower, base)
      if (score === 0) {
        sum = 0
        break
      }
      sum += score
    }
    if (sum === 0) continue
    const opened = recent.get(path)
    const bonus =
      opened !== undefined ? Math.max(CHANGED_BONUS + 1, RECENT_BONUS - opened) : changed.has(path) ? CHANGED_BONUS : 0
    scored.push({ path, score: sum / typed.length + bonus })
  }
  return scored
    .sort((a, b) => b.score - a.score || a.path.length - b.path.length || (a.path < b.path ? -1 : 1))
    .slice(0, limit)
    .map(({ path }) => hit(path))
}

export function fileMatchRanges(path: string, query: string): [number, number][] {
  const lower = path.toLowerCase()
  const base = lower.lastIndexOf("/") + 1
  const marked = new Set<number>()
  for (const word of words(query)) {
    const inName = lower.indexOf(word, base)
    const at = inName >= 0 ? inName : lower.indexOf(word)
    const cells =
      at >= 0
        ? Array.from({ length: word.length }, (_, i) => at + i)
        : (subsequence(word, lower, base) ?? subsequence(word, lower, 0) ?? [])
    for (const cell of cells) marked.add(cell)
  }
  const ranges: [number, number][] = []
  for (const cell of [...marked].sort((a, b) => a - b)) {
    const last = ranges.at(-1)
    if (last && last[1] === cell) last[1] = cell + 1
    else ranges.push([cell, cell + 1])
  }
  return ranges
}
