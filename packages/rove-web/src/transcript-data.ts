import { cardsAsText } from "@sma1lboy/rove-core/cards/cards.ts"
import { readSentLine, sentLine } from "@sma1lboy/rove-core/lib/connector-sent.ts"
import type { MessageVia } from "@sma1lboy/rove-core/types/engine.ts"
import { BOT_QUIET, botHidden, dropSilentCheckins } from "./bots.ts"
import { type ConnectorCall, type ConnectorReply, connectorCall, connectorReply } from "./connector-reply.ts"
import { t } from "./i18n/index.ts"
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
  readonly via?: MessageVia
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
  readonly declined?: boolean
  readonly tokensBefore?: number
}

export interface ToolLine {
  readonly callId: string
  readonly name: string
  readonly summary: string
  readonly full?: string
  readonly input?: unknown
  readonly at?: string
  readonly call?: ConnectorCall
  readonly reply?: ConnectorReply
}

export interface Entry {
  readonly index: number
  readonly role: "user" | "assistant" | "system"
  readonly at: string
  readonly text: string
  readonly tools: readonly ToolLine[]
  readonly images?: readonly string[]
  readonly files?: readonly string[]
  readonly notice?: Notice
  readonly via?: MessageVia
  readonly compaction?: { readonly tokensBefore?: number }
}

export interface Notice {
  readonly kind: string
  readonly status?: string
  readonly summary: string
  readonly details: string
  readonly rove?: "peer" | "report" | "worker" | "gate" | "routine"
  readonly from?: string
}

export interface Transcript {
  readonly entries: readonly Entry[]
  readonly failed: ReadonlySet<string>
  readonly declined: ReadonlySet<string>
  readonly outputs: ReadonlyMap<string, string>
  readonly toolImages: ReadonlyMap<string, readonly string[]>
  readonly ended: ReadonlyMap<string, string>
  readonly thoughts: ReadonlyMap<number, { readonly at: string; readonly text: string }>
}

export const EMPTY: Transcript = {
  entries: [],
  failed: new Set(),
  declined: new Set(),
  outputs: new Map(),
  toolImages: new Map(),
  ended: new Map(),
  thoughts: new Map(),
}

const OUTPUT_CHARS = 4000

function outputText(output: unknown, max = OUTPUT_CHARS): string {
  const text =
    typeof output === "string"
      ? output
      : Array.isArray(output)
        ? output.map((part) => (typeof part?.text === "string" ? part.text : "")).join("\n")
        : output == null
          ? ""
          : JSON.stringify(output)
  return text.slice(0, max)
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

export function briefPath(path: string): string {
  if (path.length <= PATH_CHARS) return path
  const parts = path.split("/").filter((part) => part !== "")
  return parts.length > 3 ? `…/${parts.slice(-3).join("/")}` : path
}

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

function parseRove(text: string): Notice | null {
  const hit = text.match(/^\[ROVE (PEER|REPORT|WORKER|GATE|ROUTINE)\b[^\]]*\] ?([\s\S]*)$/)
  if (!hit) return null
  const rove = (hit[1] as string).toLowerCase() as NonNullable<Notice["rove"]>
  const from = rove === "peer" ? hit[2]?.match(/^from task (\S+)/)?.[1] : undefined
  const run = rove === "routine" ? hit[2]?.match(/^"(.*)" run #\d+/)?.[1] : undefined
  const body = (rove === "peer" || run ? (hit[2] as string).replace(/^[^\n]*\n*/, "") : (hit[2] as string)).trim()
  const first = run ?? body.split("\n").find((line) => line.trim()) ?? ""
  const status = first.match(/\b(succeeded|failed)\b/)?.[1]
  const said = first.replace(/^(succeeded|failed):\s*/, "").replace(/^#+\s*/, "")
  return {
    kind: rove,
    ...(status ? { status } : {}),
    summary: clip(said),
    details: body,
    rove,
    ...(from ? { from } : {}),
  }
}

export function parseNotice(text: string): Notice | null {
  const rove = parseRove(text.trim())
  if (rove) return rove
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

/** Codex's `exec` tool takes JavaScript that calls `tools.<name>({ cmd: "…" })`; the shell commands are what it ran. */
function codeModeCommands(code: string): string | null {
  if (!/\btools\.\w+\(/.test(code)) return null
  const quoted = [...code.matchAll(/\btools\.\w+\(\{\s*cmd\s*:\s*("(?:[^"\\]|\\.)*")/g)].map(([, cmd = '""']) => {
    try {
      return String(JSON.parse(cmd))
    } catch {
      return cmd.slice(1, -1)
    }
  })
  return quoted.length > 0
    ? quoted.join("\n")
    : [...new Set([...code.matchAll(/\btools\.(\w+)\(/g)].map(([, name = ""]) => name))].join(", ")
}

function toolArgument(input: unknown): { text: string; kind: "command" | "path" | "other" } {
  if (typeof input === "string") {
    const commands = codeModeCommands(input)
    return commands ? { text: commands, kind: "command" } : { text: input, kind: "other" }
  }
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

export function askedQuestions(input: unknown): string[] {
  const list = (input as { questions?: unknown } | null)?.questions
  return Array.isArray(list) ? list.flatMap((q) => (typeof q?.question === "string" ? [q.question] : [])) : []
}

/** The picks in Claude's AskUserQuestion result (`"question"="answer", …`), in the order asked. */
export function askedAnswers(output: string | undefined): string[] {
  return output ? [...output.matchAll(/"(?:[^"\\]|\\.)*"="((?:[^"\\]|\\.)*)"/g)].map(([, answer = ""]) => answer) : []
}

export function toolBrief(input: unknown): { summary: string; full?: string } {
  const asked = askedQuestions(input).join("\n").slice(0, FULL_CHARS)
  if (asked) return { summary: clip(asked), full: asked }
  const { text, kind } = toolArgument(input)
  const whole = text.trim()
  const summary = kind === "command" ? briefCommand(whole) : kind === "path" ? clip(briefPath(whole)) : clip(whole)
  return summary === whole ? { summary } : { summary, full: whole.slice(0, FULL_CHARS) }
}

export function toolSummary(input: unknown): string {
  return toolBrief(input).summary
}

function roleOf(role: string | undefined): Entry["role"] | null {
  return role === "user" || role === "assistant" || role === "system" ? role : null
}

function parsePage(
  messages: readonly RawMessage[],
  firstIndex: number,
): {
  entries: Entry[]
  failed: string[]
  declined: string[]
  outputs: [string, string][]
  toolImages: [string, string[]][]
  ended: [string, string][]
  thoughts: [number, { at: string; text: string }][]
} {
  const entries: Entry[] = []
  const failed: string[] = []
  const declined: string[] = []
  const outputs: [string, string][] = []
  const toolImages: [string, string[]][] = []
  const ended: [string, string][] = []
  const thoughts: [number, { at: string; text: string }][] = []
  messages.forEach((message, offset) => {
    const role = roleOf(message.role)
    if (!role) return
    const texts: string[] = []
    const tools: ToolLine[] = []
    const images: string[] = []
    const compaction = message.blocks?.find((b) => b.type === "compaction")
    if (compaction) {
      const tokensBefore = compaction.tokensBefore
      entries.push({
        index: firstIndex + offset,
        role: "system",
        at: message.timestamp ?? "",
        text: "",
        tools: [],
        compaction: typeof tokensBefore === "number" ? { tokensBefore } : {},
      })
      return
    }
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
      else if (block.type === "image" && block.path && block.callId) {
        const shown = toolImages.find(([id]) => id === block.callId)
        if (shown) shown[1].push(block.path)
        else toolImages.push([block.callId, [block.path]])
      } else if (block.type === "image" && block.path) images.push(block.path)
      else if (block.type === "tool_call") {
        const call = role === "assistant" ? connectorCall(block.input) : null
        tools.push({
          callId: block.callId ?? "",
          name: block.name ?? "tool",
          ...toolBrief(block.input),
          input: block.input,
          ...(message.timestamp ? { at: message.timestamp } : {}),
          ...(call ? { call } : {}),
        })
      } else if (block.type === "tool_result" && block.callId) {
        if (block.isError) failed.push(block.callId)
        if (block.declined) declined.push(block.callId)
        const record = block.isError ? null : readSentLine(outputText(block.output, Number.POSITIVE_INFINITY))
        const text = record ? sentLine(record) : outputText(block.output)
        if (text) outputs.push([block.callId, text])
        if (message.timestamp) ended.push([block.callId, message.timestamp])
      }
    }
    const via = role === "user" ? message.via : undefined
    if (via) {
      entries.push({
        index: firstIndex + offset,
        role,
        at: message.timestamp ?? "",
        text: via.text,
        tools: [],
        via,
        ...(via.images?.length ? { images: via.images } : {}),
        ...(via.files?.length ? { files: via.files } : {}),
      })
      return
    }
    if (texts.length === 0 && tools.length === 0 && images.length === 0) return
    const raw = texts.join("\n\n")
    const said = role === "assistant" && tools.length > 0 && raw === BOT_QUIET ? "" : raw
    const notice = tools.length === 0 && role !== "assistant" ? parseNotice(said) : null
    const entry: Entry = notice
      ? { index: firstIndex + offset, role: "system", at: message.timestamp ?? "", text: notice.summary, tools, notice }
      : { index: firstIndex + offset, role, at: message.timestamp ?? "", text: said, tools }
    entries.push(images.length > 0 ? { ...entry, images } : entry)
  })
  return { entries, failed, declined, outputs, toolImages, ended, thoughts }
}

export function addPage(base: Transcript, messages: readonly RawMessage[], firstIndex: number): Transcript {
  const page = parsePage(messages, firstIndex)
  const byIndex = new Map(base.entries.map((entry) => [entry.index, entry]))
  for (const entry of page.entries) byIndex.set(entry.index, entry)
  const failed = page.failed.length > 0 ? new Set([...base.failed, ...page.failed]) : base.failed
  const declined = page.declined.length > 0 ? new Set([...base.declined, ...page.declined]) : base.declined
  const outputs = page.outputs.length > 0 ? new Map([...base.outputs, ...page.outputs]) : base.outputs
  const toolImages = page.toolImages.length > 0 ? new Map([...base.toolImages, ...page.toolImages]) : base.toolImages
  const ended = page.ended.length > 0 ? new Map([...base.ended, ...page.ended]) : base.ended
  const thoughts = page.thoughts.length > 0 ? new Map([...base.thoughts, ...page.thoughts]) : base.thoughts
  const done = (id: string) => (outputs.has(id) || ended.has(id)) && !failed.has(id)
  const settle = (tool: ToolLine): ToolLine => {
    const reply =
      tool.call && !tool.reply && done(tool.callId) ? connectorReply(tool.call, outputs.get(tool.callId) ?? "") : null
    return reply ? { ...tool, reply } : tool
  }
  const entries = [...byIndex.values()]
    .sort((a, b) => a.index - b.index)
    .map((entry) => {
      const tools = entry.tools.map(settle)
      return tools.some((tool, i) => tool !== entry.tools[i]) ? { ...entry, tools } : entry
    })
  return {
    entries,
    failed,
    declined,
    outputs,
    toolImages,
    ended,
    thoughts,
  }
}

export function splitImageRefs(text: string): { text: string; images: string[] } {
  const images: string[] = []
  const rest = text.replace(/^images\[\d+\]: (\/.+)\n?/gm, (_, path: string) => {
    images.push(path.trim())
    return ""
  })
  return { text: rest.trim(), images }
}

export function foldToolRuns(entries: readonly Entry[]): Entry[] {
  const rows: Entry[] = []
  for (const entry of entries) {
    const last = rows.at(-1)
    if (
      last &&
      entry.text === "" &&
      entry.role === "assistant" &&
      last.role === "assistant" &&
      last.text.trim() !== BOT_QUIET
    )
      rows[rows.length - 1] = { ...last, tools: [...last.tools, ...entry.tools] }
    else rows.push(entry)
  }
  return rows
}

export interface HitRef {
  readonly at: string
  readonly role: string
  readonly snippet: string
}

const plain = (text: string): string =>
  text
    .replace(/[*_`]+/g, "")
    .replace(/[…\s]+/g, " ")
    .trim()
    .toLowerCase()

export function locateHit(entries: readonly Entry[], hit: HitRef): number | null {
  const exact = entries.find((entry) => entry.at === hit.at && entry.role === hit.role)
  if (exact) return exact.index
  const words = plain(hit.snippet)
  if (!words) return null
  return entries.find((entry) => entry.role === hit.role && plain(entry.text).includes(words))?.index ?? null
}

export function hitIsOlder(entries: readonly Entry[], hit: HitRef): boolean {
  const first = entries[0]
  if (!first) return true
  const [a, b] = [Date.parse(first.at), Date.parse(hit.at)]
  return Number.isNaN(a) || Number.isNaN(b) ? true : a > b
}

export function entryMarkdown(entry: Entry, failed: ReadonlySet<string>, declined = EMPTY.declined): string {
  const mark = (id: string) => (declined.has(id) ? " (declined)" : failed.has(id) ? " (failed)" : "")
  const calls = entry.tools.map(
    (tool) => `- \`${tool.name}\`${tool.summary ? ` ${tool.summary}` : ""}${mark(tool.callId)}`,
  )
  return [entry.text, calls.join("\n")].filter((part) => part !== "").join("\n\n")
}

const sameReply = (text: string): string => text.replace(/\s+/g, " ").trim()

export function dropConnectorEchoes(entries: readonly Entry[], failed: ReadonlySet<string>): Entry[] {
  const out: Entry[] = []
  for (const entry of entries) {
    const prev = out.at(-1)
    if (
      prev?.role === "assistant" &&
      entry.role === "assistant" &&
      entry.tools.length === 0 &&
      !entry.images?.length &&
      entry.text !== "" &&
      prev.tools.some(
        (tool) => tool.reply && !failed.has(tool.callId) && sameReply(tool.reply.text) === sameReply(entry.text),
      )
    )
      continue
    out.push(entry)
  }
  return out
}

export function visibleEntries(transcript: Transcript | undefined): Entry[] {
  if (!transcript) return []
  return dropConnectorEchoes(
    foldToolRuns(dropSilentCheckins(transcript.entries)).filter((entry) => !botHidden(entry)),
    transcript.failed,
  )
}

export function entryCopyText(entry: Entry, failed: ReadonlySet<string>, declined = EMPTY.declined): string {
  if (entry.text === "") {
    const sent = entry.tools.flatMap((tool) => (tool.reply && !failed.has(tool.callId) ? [tool.reply.text] : []))
    return sent.length > 0 ? sent.join("\n\n") : entryMarkdown(entry, failed, declined)
  }
  return entry.role === "assistant" ? cardsAsText(entry.text, t("transcript.cardLocationElsewhere")) : entry.text
}

const DAY_GAP_MS = 30 * 60_000

export function dayBreak(prev: Entry | undefined, entry: Entry): boolean {
  const at = Date.parse(entry.at)
  if (entry.role === "system" || Number.isNaN(at)) return false
  return !prev || at - Date.parse(prev.at) > DAY_GAP_MS
}
