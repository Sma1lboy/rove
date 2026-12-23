export interface FileQuery {
  readonly text: string
  readonly line?: number
  readonly column?: number
}

const PLACE = /(?::(\d+)(?:-\d+|:(\d+))?|#L(\d+)(?:-L?\d+)?|:)$/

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
