export interface FileQuery {
  readonly text: string
  readonly line?: number
  readonly column?: number
}

const PLACE = /(?::(\d+)(?:-\d+|:(\d+))?:?|#L(\d+)(?:-L?\d+)?|(?<=\.\w+)\((\d+)(?:[,:]\s*(\d+))?\):?|:)$/
const QUOTED = /^(?:File )?(["'`])(.+?)\1(?:, line (\d+)\b.*|(.*))$/
const FILE_URL = /^file:\/\/(?:localhost)?(?=\/)/i

function unwrapped(raw: string): string {
  const quoted = QUOTED.exec(raw)
  const text = quoted ? `${quoted[2]}${quoted[3] ? `:${quoted[3]}` : (quoted[4] ?? "")}` : raw
  if (!FILE_URL.test(text)) return text
  const path = text.replace(FILE_URL, "")
  try {
    return decodeURIComponent(path)
  } catch {
    return path
  }
}

export function parseFileQuery(raw: string): FileQuery {
  const typed = unwrapped(raw.trim()).replace(/^\.\//, "")
  const place = PLACE.exec(typed)
  if (!place) return { text: typed }
  const line = Number(place[1] ?? place[3] ?? place[4] ?? 0)
  const column = Number(place[2] ?? place[5] ?? 0)
  return {
    text: typed.slice(0, place.index),
    ...(line > 0 ? { line } : {}),
    ...(line > 0 && column > 0 ? { column } : {}),
  }
}
