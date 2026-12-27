export const OPEN_TOPIC = "open"
export const MEMORY_TYPES = ["user", "feedback", "project", "reference"] as const
export type MemoryType = (typeof MEMORY_TYPES)[number]
export const INDEX_LINES = 200
export const INDEX_BYTES = 25 * 1024
const NEAR = 0.8
const REWRITE_TO = 0.7

const LEAD = /^(\s*)((?:[-*+]|\d+[.)]|#{1,6})\s+)?/
const FRONT = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/
const MODIFIED = /^modified:.*$/m
const PLAIN_VALUE = /^[\p{L}\p{N}][^:#\n]*$/u

export const bare = (text: string): string =>
  text
    .split("\n")
    .map((line) => line.trim().replace(/^[-*+]\s+/, ""))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim()

const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim()

export function newTopic(topic: string, type: MemoryType, description: string, body: string): string {
  const said = oneLine(description)
  const value = PLAIN_VALUE.test(said) ? said : JSON.stringify(said)
  return `---\nname: ${topic}\ndescription: ${value}\ntype: ${type}\n---\n\n${body.trim()}\n`
}

export function stampTopic(text: string, now = Date.now()): string {
  const fields = FRONT.exec(text)?.[1]
  if (!fields || !/^\w+:/m.test(fields)) return text
  const line = `modified: ${new Date(now).toISOString()}`
  const next = MODIFIED.test(fields) ? fields.replace(MODIFIED, line) : `${fields}\n${line}`
  const from = text.indexOf("\n") + 1
  return `${text.slice(0, from)}${next}${text.slice(from + fields.length)}`
}

function describedAs(text: string): string {
  const value = /^description:[ \t]*(.*?)\s*$/m.exec(FRONT.exec(text)?.[1] ?? "")?.[1] ?? ""
  try {
    return value.startsWith('"') ? String(JSON.parse(value)) : value
  } catch {
    return value
  }
}

const LINK = /^\s*(?:[-*+]\s+)?\[[^\]]*\]\(([^)]*)\)/
const pointsTo = (line: string, topic: string): boolean =>
  LINK.exec(line)?.[1]?.replace(/^(?:\.\/)?(?:memory\/)?/, "") === `${topic}.md`

export function indexTopic(index: string, topic: string, description: string): string {
  if (index.split("\n").some((line) => pointsTo(line, topic))) return index
  const gap = index && !index.endsWith("\n") ? "\n" : ""
  return `${index}${gap}- [${topic}](memory/${topic}.md) — ${oneLine(description)}\n`
}

export const unindexTopic = (index: string, topic: string): string =>
  index
    .split("\n")
    .filter((line) => !pointsTo(line, topic))
    .join("\n")

export function reindexTopic(index: string, topic: string, before: string, after: string): string {
  const [was, now] = [describedAs(before), describedAs(after)]
  if (!was || !now || was === now) return index
  return index
    .split("\n")
    .map((line) => {
      if (!pointsTo(line, topic)) return line
      const link = LINK.exec(line)?.[0] ?? ""
      return link + line.slice(link.length).replace(was, () => now)
    })
    .join("\n")
}

export interface LineEdit {
  readonly text: string
  readonly was: string
  readonly now: string
}

const indent = (line = ""): number => (line.trim() ? line.length - line.trimStart().length : 0)
const clip = (line: string): string => (line.length > 200 ? `${line.slice(0, 200)}…` : line)

export function changeLine(
  text: string,
  old: string,
  next: string,
  plain: (line: string) => string,
  write: (was: string, next: string) => string,
): LineEdit {
  if (old.trim().includes("\n")) throw new Error("--old is part of one line; to change several, edit each one")
  const want = plain(old)
  if (!want) throw new Error("--old is empty")
  const lines = text.split("\n")
  const found = lines.flatMap((line, at) => (plain(line).includes(want) ? [at] : []))
  const whole = found.filter((at) => plain(lines[at] as string) === want)
  const hits = whole.length === 1 ? whole : found
  if (hits.length === 0) throw new Error(`nothing changed: no line has "${clip(want)}"; read the file with \`memory\``)
  if (hits.length > 1) {
    const listed = hits.slice(0, 10).map((at) => `${at + 1}: ${clip(lines[at] as string)}`)
    const how =
      whole.length === hits.length
        ? "they are the same, so remove the extra ones with `memory-save`"
        : "give a longer --old that only one of them has"
    throw new Error(`nothing changed: ${hits.length} lines have "${clip(want)}"; ${how}\n${listed.join("\n")}`)
  }
  const at = hits[0] as number
  const was = lines[at] as string
  const gone = !next.trim()
  if (gone && indent(lines[at + 1]) > indent(was))
    throw new Error("nothing changed: lines are indented under that one; remove them first, or use `memory-save`")
  const now = gone ? "" : write(was, next.trim())
  lines.splice(at, 1, ...(gone ? [] : [now]))
  return { text: lines.join("\n"), was, now }
}

export const editLine = (text: string, old: string, next: string): LineEdit =>
  changeLine(text, old, next, bare, (was, to) => {
    const [, space = "", mark = ""] = LEAD.exec(was) ?? []
    return `${space}${LEAD.exec(to)?.[2] ? "" : mark}${to}`
  })

export interface IndexSize {
  readonly lines: number
  readonly bytes: number
  readonly notice?: string
  readonly error?: string
}

export function indexSize(text: string): IndexSize {
  const body = text.trimEnd()
  const lines = body ? body.split("\n").length : 0
  const bytes = Buffer.byteLength(body)
  const is = `MEMORY.md is ${lines} lines, ${Math.ceil(bytes / 1024)} KB`
  const limit = `${INDEX_LINES} lines or ${INDEX_BYTES / 1024} KB`
  const how =
    "one line per memory, detail moved into memory files, what is outdated or finished deleted, and duplicates merged"
  const aim = `under ${INDEX_LINES * REWRITE_TO} lines and ${Math.floor((INDEX_BYTES * REWRITE_TO) / 1024)} KB`
  if (lines > INDEX_LINES || bytes > INDEX_BYTES)
    return {
      lines,
      bytes,
      error: `This write succeeded, but ${is}. Only the first ${limit} load in a new conversation, so what comes after is already invisible there. Rewrite it now to ${aim}: ${how}. Keep every rule and preference the owner gave.`,
    }
  if (lines >= INDEX_LINES * NEAR || bytes >= INDEX_BYTES * NEAR)
    return { lines, bytes, notice: `${is}, near the ${limit} that load in a new conversation. Shorten it: ${how}.` }
  return { lines, bytes }
}

export function loadedIndex(text: string): string {
  const body = text.trimEnd()
  const lines = body.split("\n")
  let bytes = 0
  let kept = 0
  for (const line of lines.slice(0, INDEX_LINES)) {
    bytes += Buffer.byteLength(line) + (kept ? 1 : 0)
    if (bytes > INDEX_BYTES) break
    kept++
  }
  if (kept === lines.length) return body
  const start = kept
    ? lines.slice(0, kept).join("\n")
    : new TextDecoder().decode(Buffer.from(body).subarray(0, INDEX_BYTES), { stream: true })
  return `${start}\n\n(${lines.length - kept} more lines of MEMORY.md are not loaded: it is over ${INDEX_LINES} lines or ${INDEX_BYTES / 1024} KB. \`rove api memory\` reads it all.)`
}
