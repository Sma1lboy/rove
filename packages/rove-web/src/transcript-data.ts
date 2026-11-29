/**
 * The Chat tab's data: an `output.read` history page (the engine's neutral `Message`s, claude and codex alike) as the
 * readable entries the tab draws, merged page by page as older ones load and new ones arrive. Pure, so the shaping,
 * search and export rules can be tested without a page.
 */

/** The slice of an `output.read` reply the tab reads. */
export interface ReadReply {
  readonly source?: "history" | "terminal"
  readonly history?: {
    readonly messages?: readonly RawMessage[]
    readonly firstIndex?: number
    readonly totalMessages?: number
  }
  readonly terminal?: { readonly tail?: readonly string[] }
  readonly cursor?: string | null
  readonly olderCursor?: string | null
  readonly fallbackReason?: string | null
}

/** Shape of a bridge `transcript.update` push frame. */
export interface TranscriptUpdateEvent {
  readonly taskId: string
  readonly tab?: string
  readonly reset?: boolean
  readonly source: "history" | "terminal"
  readonly history?: {
    readonly messages?: readonly RawMessage[]
    readonly firstIndex?: number
    readonly totalMessages?: number
  }
  readonly terminal?: { readonly tail?: readonly string[] }
  readonly cursor: string | null
  readonly olderCursor?: string | null
}

export function isTranscriptUpdateEvent(data: unknown): data is TranscriptUpdateEvent {
  if (!data || typeof data !== "object") return false
  const e = data as Record<string, unknown>
  return typeof e.taskId === "string" && (e.source === "history" || e.source === "terminal")
}

export interface RawMessage {
  readonly role?: string
  readonly timestamp?: string
  readonly blocks?: readonly RawBlock[]
}

export type RawBlock = {
  readonly type?: string
  readonly text?: string
  readonly path?: string
  readonly callId?: string
  readonly name?: string
  readonly input?: unknown
  readonly output?: unknown
  readonly isError?: boolean
}

export interface ToolLine {
  readonly callId: string
  readonly name: string
  /** The one argument that says what the call did, shortened to read at a glance: the command without its `cd`, a path by its tail. */
  readonly summary: string
  /** That argument whole, when `summary` cut it: shown on expand and on hover. */
  readonly full?: string
  /** The call's input as the engine wrote it. */
  readonly input?: unknown
}

export interface Entry {
  /** Transcript index: stable while the conversation grows, and what a page's `firstIndex` counts. */
  readonly index: number
  readonly role: "user" | "assistant" | "system"
  readonly at: string
  readonly text: string
  readonly tools: readonly ToolLine[]
  /** Paths of the pictures attached to it, on the engine's machine; absent when there are none. */
  readonly images?: readonly string[]
  /** Set when the message is a notice an engine's harness wrote into the conversation, not something a person said. */
  readonly notice?: Notice
}

/** A harness notice: a message that is one tagged block (`<task-notification>…</task-notification>`). */
export interface Notice {
  /** The block's tag, with spaces: `task notification`. */
  readonly kind: string
  /** Its `<status>` when it has one. */
  readonly status?: string
  /** Its `<summary>`, else its first line of words. */
  readonly summary: string
  /** Its fields as `name: value` lines, for the fold. */
  readonly details: string
}

export interface Transcript {
  /** Ascending by index, one per message that has something to read. */
  readonly entries: readonly Entry[]
  /** Calls whose result came back as an error; a result may land on a later page than its call. */
  readonly failed: ReadonlySet<string>
  /** Each call's result as text, by call id, cut at `OUTPUT_CHARS`. */
  readonly outputs: ReadonlyMap<string, string>
  /** When each call's result was written, by call id. */
  readonly ended: ReadonlyMap<string, string>
  /** The engine's written reasoning, by the index of the message it came in. The Chat tab does not draw it. */
  readonly thoughts: ReadonlyMap<number, { readonly at: string; readonly text: string }>
}

export const EMPTY: Transcript = {
  entries: [],
  failed: new Set(),
  outputs: new Map(),
  ended: new Map(),
  thoughts: new Map(),
}

const OUTPUT_CHARS = 4000

/** A tool result as text: a string as is, text parts joined, anything else as JSON. */
function outputText(output: unknown): string {
  const text =
    typeof output === "string"
      ? output
      : Array.isArray(output)
        ? output.map((part) => (typeof part?.text === "string" ? part.text : "")).join("\n")
        : output == null
          ? ""
          : JSON.stringify(output)
  return text.slice(0, OUTPUT_CHARS)
}

const SUMMARY_KEYS = ["command", "cmd", "file_path", "path", "pattern", "query", "url", "description", "prompt"]
const COMMAND_KEYS = new Set(["command", "cmd"])
const PATH_KEYS = new Set(["file_path", "path"])
const SUMMARY_CHARS = 100
const FULL_CHARS = 4000
const PATH_CHARS = 48

function clip(text: string): string {
  const line = (text.split("\n").find((l) => l.trim() !== "") ?? "").trim()
  return line.length > SUMMARY_CHARS ? `${line.slice(0, SUMMARY_CHARS - 1)}…` : line
}

/** A long path by its last three segments. */
export function briefPath(path: string): string {
  if (path.length <= PATH_CHARS) return path
  const parts = path.split("/").filter((part) => part !== "")
  return parts.length > 3 ? `…/${parts.slice(-3).join("/")}` : path
}

/**
 * A shell command as its point: the `cd … &&` and `VAR=…` it starts with dropped, a heredoc's body counted
 * instead of shown, and long paths by their tails.
 */
export function briefCommand(command: string): string {
  const lines = command.split("\n")
  let line = (lines.find((l) => l.trim() !== "") ?? "").trim()
  for (let prev = ""; prev !== line; ) {
    prev = line
    line = line.replace(/^cd\s+(?:"[^"]*"|'[^']*'|\S+)\s*(?:&&|;)\s*/, "").replace(/^[A-Za-z_][A-Za-z0-9_]*=\S*\s+/, "")
  }
  const heredoc = line.match(/\s*<<-?\s*['"]?\w+['"]?/)
  if (heredoc?.index !== undefined) {
    const rest = lines.length - 2
    line = `${line.slice(0, heredoc.index)}${rest > 0 ? ` (${rest} lines)` : ""}`
  }
  line = line.replace(/(?:~|\.{0,2})?\/[^\s"'|;&<>()]+/g, (path) => briefPath(path))
  return line.length > SUMMARY_CHARS ? `${line.slice(0, SUMMARY_CHARS - 1)}…` : line
}

/** A message that is one tagged block, as a notice; null for anything a person or the agent wrote. */
export function parseNotice(text: string): Notice | null {
  const block = text.trim().match(/^<([a-z][a-z0-9]*(?:-[a-z0-9]+)+)>([\s\S]*)<\/\1>$/)
  if (!block) return null
  const [, tag = "", inner = ""] = block
  const fields = [...inner.matchAll(/<([a-z][a-z0-9-]*)>([\s\S]*?)<\/\1>/g)].map(
    ([, name = "", value = ""]) => [name, value.trim()] as const,
  )
  const field = (name: string): string | undefined => fields.find(([key]) => key === name)?.[1]
  const words = inner.replace(/<[^>]+>/g, " ").trim()
  const status = field("status")
  return {
    kind: tag.replaceAll("-", " "),
    ...(status ? { status } : {}),
    summary: clip(field("summary") ?? words),
    details: fields.length > 0 ? fields.map(([name, value]) => `${name}: ${value}`).join("\n") : words,
  }
}

/** The argument of a tool call that says what it did, from its vendor-shaped input, and which kind it is. */
function toolArgument(input: unknown): { text: string; kind: "command" | "path" | "other" } {
  if (typeof input === "string") return { text: input, kind: "other" }
  if (!input || typeof input !== "object") return { text: "", kind: "other" }
  const fields = input as Record<string, unknown>
  const as = (value: unknown): string =>
    typeof value === "string"
      ? value
      : Array.isArray(value) && value.every((v) => typeof v === "string")
        ? value.join(" ")
        : ""
  const lower = new Map<string, unknown>()
  for (const [k, v] of Object.entries(fields)) lower.set(k.toLowerCase(), v)
  for (const key of SUMMARY_KEYS) {
    const text = as(fields[key] ?? lower.get(key))
    if (text.trim()) return { text, kind: COMMAND_KEYS.has(key) ? "command" : PATH_KEYS.has(key) ? "path" : "other" }
  }
  for (const value of Object.values(fields)) {
    const text = as(value)
    if (text.trim()) return { text, kind: "other" }
  }
  return { text: "", kind: "other" }
}

/** A tool call in one short line, and the whole argument when the line cut it. */
export function toolBrief(input: unknown): { summary: string; full?: string } {
  const { text, kind } = toolArgument(input)
  const whole = text.trim()
  const summary = kind === "command" ? briefCommand(whole) : kind === "path" ? clip(briefPath(whole)) : clip(whole)
  return summary === whole ? { summary } : { summary, full: whole.slice(0, FULL_CHARS) }
}

/** What a tool call was about: a command line, a file, a pattern; "" when none reads as text. */
export function toolSummary(input: unknown): string {
  return toolBrief(input).summary
}

function roleOf(role: string | undefined): Entry["role"] | null {
  return role === "user" || role === "assistant" || role === "system" ? role : null
}

/** One history page's messages as entries; a message that only carries tool results or thinking has nothing to read and is skipped. */
function parsePage(
  messages: readonly RawMessage[],
  firstIndex: number,
): {
  entries: Entry[]
  failed: string[]
  outputs: [string, string][]
  ended: [string, string][]
  thoughts: [number, { at: string; text: string }][]
} {
  const entries: Entry[] = []
  const failed: string[] = []
  const outputs: [string, string][] = []
  const ended: [string, string][] = []
  const thoughts: [number, { at: string; text: string }][] = []
  messages.forEach((message, offset) => {
    const role = roleOf(message.role)
    if (!role) return
    const texts: string[] = []
    const tools: ToolLine[] = []
    const images: string[] = []
    const thought = (message.blocks ?? []).flatMap((b) =>
      b.type === "thinking" && b.text?.trim() ? [b.text.trim()] : [],
    )
    if (thought.length > 0)
      thoughts.push([
        firstIndex + offset,
        { at: message.timestamp ?? "", text: thought.join("\n\n").slice(0, OUTPUT_CHARS) },
      ])
    for (const block of message.blocks ?? []) {
      if (block.type === "text" && block.text?.trim()) texts.push(block.text.trim())
      else if (block.type === "image" && block.path) images.push(block.path)
      else if (block.type === "tool_call") {
        tools.push({
          callId: block.callId ?? "",
          name: block.name ?? "tool",
          ...toolBrief(block.input),
          input: block.input,
        })
      } else if (block.type === "tool_result" && block.callId) {
        if (block.isError) failed.push(block.callId)
        const text = outputText(block.output)
        if (text) outputs.push([block.callId, text])
        if (message.timestamp) ended.push([block.callId, message.timestamp])
      }
    }
    if (texts.length === 0 && tools.length === 0 && images.length === 0) return
    const said = texts.join("\n\n")
    // A harness notice reads as its summary everywhere (search, copy, export); the card shows the rest.
    const notice = tools.length === 0 && role !== "assistant" ? parseNotice(said) : null
    const entry: Entry = notice
      ? { index: firstIndex + offset, role: "system", at: message.timestamp ?? "", text: notice.summary, tools, notice }
      : { index: firstIndex + offset, role, at: message.timestamp ?? "", text: said, tools }
    entries.push(images.length > 0 ? { ...entry, images } : entry)
  })
  return { entries, failed, outputs, ended, thoughts }
}

/** `page` folded into `base`: its entries replace any of the same index, and the whole stays in index order. */
export function addPage(base: Transcript, messages: readonly RawMessage[], firstIndex: number): Transcript {
  const page = parsePage(messages, firstIndex)
  const byIndex = new Map(base.entries.map((entry) => [entry.index, entry]))
  for (const entry of page.entries) byIndex.set(entry.index, entry)
  const failed = page.failed.length > 0 ? new Set([...base.failed, ...page.failed]) : base.failed
  const outputs = page.outputs.length > 0 ? new Map([...base.outputs, ...page.outputs]) : base.outputs
  const ended = page.ended.length > 0 ? new Map([...base.ended, ...page.ended]) : base.ended
  const thoughts = page.thoughts.length > 0 ? new Map([...base.thoughts, ...page.thoughts]) : base.thoughts
  return { entries: [...byIndex.values()].sort((a, b) => a.index - b.index), failed, outputs, ended, thoughts }
}

/** A message's words and the images its text names: Rove's own `images[N]: /path` lines come out of the text, to be drawn as previews. */
export function splitImageRefs(text: string): { text: string; images: string[] } {
  const images: string[] = []
  const rest = text.replace(/^images\[\d+\]: (\/.+)\n?/gm, (_, path: string) => {
    images.push(path.trim())
    return ""
  })
  return { text: rest.trim(), images }
}

/** The thread as the tab draws it: an agent message that only ran tools joins the agent message before it, so a working stretch reads as one message with one list of calls. */
export function foldToolRuns(entries: readonly Entry[]): Entry[] {
  const rows: Entry[] = []
  for (const entry of entries) {
    const last = rows.at(-1)
    if (last && entry.text === "" && entry.role === "assistant" && last.role === "assistant")
      rows[rows.length - 1] = { ...last, tools: [...last.tools, ...entry.tools] }
    else rows.push(entry)
  }
  return rows
}

/** Whether one of the entry's tool lines holds `query`: the cue to open its folded calls. */
export function toolsMatch(entry: Entry, query: string): boolean {
  const needle = query.trim().toLowerCase()
  return needle !== "" && entry.tools.some((tool) => `${tool.name} ${tool.summary}`.toLowerCase().includes(needle))
}

/** Indexes of the entries whose words or tool lines hold `query` (case-insensitive), in order. */
export function findEntries(entries: readonly Entry[], query: string): number[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return []
  return entries
    .filter(
      (entry) =>
        entry.text.toLowerCase().includes(needle) ||
        entry.tools.some((tool) => `${tool.name} ${tool.summary}`.toLowerCase().includes(needle)),
    )
    .map((entry) => entry.index)
}

/** A palette conversation hit (`sessions.search`): when it was said, by whom, and the words around the match. */
export interface HitRef {
  readonly at: string
  readonly role: string
  readonly snippet: string
}

/** Words only: the search snippet and the message may differ in ellipses, spacing and emphasis marks. */
const plain = (text: string): string =>
  text
    .replace(/[*_`]+/g, "")
    .replace(/[…\s]+/g, " ")
    .trim()
    .toLowerCase()

/** The entry a hit points at: the one stamped with its time and role, else the first by that role holding its words. */
export function locateHit(entries: readonly Entry[], hit: HitRef): number | null {
  const exact = entries.find((entry) => entry.at === hit.at && entry.role === hit.role)
  if (exact) return exact.index
  const words = plain(hit.snippet)
  if (!words) return null
  return entries.find((entry) => entry.role === hit.role && plain(entry.text).includes(words))?.index ?? null
}

/** Whether a hit can still be older than what is loaded: the oldest entry is later than it (or has no time to compare). */
export function hitIsOlder(entries: readonly Entry[], hit: HitRef): boolean {
  const first = entries[0]
  if (!first) return true
  const [a, b] = [Date.parse(first.at), Date.parse(hit.at)]
  return Number.isNaN(a) || Number.isNaN(b) ? true : a > b
}

/** One message as Markdown, for Copy and Export: its words, then its tool calls as one line each. */
export function entryMarkdown(entry: Entry, failed: ReadonlySet<string>): string {
  const calls = entry.tools.map(
    (tool) =>
      `- \`${tool.name}\`${tool.summary ? ` ${tool.summary}` : ""}${failed.has(tool.callId) ? " (failed)" : ""}`,
  )
  return [entry.text, calls.join("\n")].filter((part) => part !== "").join("\n\n")
}

/** What Copy puts on the clipboard: the words alone, or the tool lines when the message said nothing. */
export function entryCopyText(entry: Entry, failed: ReadonlySet<string>): string {
  return entry.text !== "" ? entry.text : entryMarkdown(entry, failed)
}

/** The whole loaded thread as a Markdown document. */
export function exportMarkdown(
  title: string,
  entries: readonly Entry[],
  failed: ReadonlySet<string>,
  names: { readonly user: string; readonly assistant: string; readonly system: string },
): string {
  const parts = entries.map((entry) => {
    const head = `## ${names[entry.role]}${entry.at ? ` · ${entry.at}` : ""}`
    return `${head}\n\n${entryMarkdown(entry, failed)}`
  })
  return `# ${title}\n\n${parts.join("\n\n")}\n`
}
