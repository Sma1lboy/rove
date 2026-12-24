export interface SearchOptions {
  readonly query: string
  readonly matchCase?: boolean
  readonly wholeWord?: boolean
  readonly regex?: boolean
  readonly limit?: number
  readonly dir?: string
}

export interface SearchHit {
  readonly line: number
  readonly text: string
  readonly ranges: readonly (readonly [number, number])[]
}

export interface SearchFile {
  readonly path: string
  readonly hits: readonly SearchHit[]
  readonly more?: number
}

export interface SearchEnd {
  readonly matches: number
  readonly files: number
  readonly truncated?: true
  readonly timedOut?: true
  readonly stopped?: true
  readonly tooLarge?: number
}

export const SEARCH_LIMIT = 2_000
export const SEARCH_FILE_MAX_MB = 128
export const SEARCH_QUERY_MAX = 1_000

export function mergeSearchFiles(shown: readonly SearchFile[], batch: readonly SearchFile[]): readonly SearchFile[] {
  const last = shown.at(-1)
  const first = batch[0]
  if (!last || !first) return last ? shown : batch
  if (last.path !== first.path) return [...shown, ...batch]
  const more = (last.more ?? 0) + (first.more ?? 0)
  const joined = { path: last.path, hits: [...last.hits, ...first.hits], ...(more > 0 ? { more } : {}) }
  return [...shown.slice(0, -1), joined, ...batch.slice(1)]
}
