import { readdir, stat } from "node:fs/promises"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { isObject } from "@sma1lboy/rove-core/lib/pure/is-object.ts"
import type { ContentBlock, Message } from "@sma1lboy/rove-core/types/engine.ts"
import { withoutTag } from "../../../cards/react.ts"
import type { EngineHistoryReader, MatchSession } from "../../core/registry.ts"
import { userHome } from "../../core/vendor-home.ts"
import { EMPTY_HISTORY } from "../../history/empty-history.ts"
import { isJsonlLineWithinBound, readTextFileBounded } from "../../history/file-bounds"
import { type HistoryRange, type JsonlFold, fullHistory, readJsonlWindow } from "../../history/history-window.ts"
import { historyWorktree } from "../../history/history-worktree"
import { START_WINDOW_MS, matchFirstInput, transcriptPrefix } from "../../history/task-transcript.ts"
import { untagged } from "../../history/untag.ts"
import { antigravityAnswers, antigravityCall, decodeAntigravityArgs } from "./tool-call.ts"

export interface AntigravityConversation {
  readonly id: string
  readonly updatedMs: number
  readonly dirs: readonly string[]
}

function uriPath(uri: unknown): string | null {
  if (typeof uri !== "string") return null
  try {
    return fileURLToPath(uri)
  } catch {
    return null
  }
}

export function parseConversationMetadata(raw: string): AntigravityConversation[] {
  let doc: { conversations?: Record<string, { summary?: { UpdatedAt?: unknown; WorkspaceURIs?: unknown } } | null> }
  try {
    doc = JSON.parse(raw)
  } catch {
    return []
  }
  const out: AntigravityConversation[] = []
  for (const [id, entry] of Object.entries(doc?.conversations ?? {})) {
    const summary = entry?.summary
    if (!/^[a-zA-Z0-9_-]+$/.test(id) || !summary) continue
    const updatedMs = typeof summary.UpdatedAt === "string" ? Date.parse(summary.UpdatedAt) : Number.NaN
    const dirs = (Array.isArray(summary.WorkspaceURIs) ? summary.WorkspaceURIs : [])
      .map(uriPath)
      .filter((dir): dir is string => dir !== null)
    if (dirs.length > 0 || summary.WorkspaceURIs === null)
      out.push({ id, updatedMs: Number.isNaN(updatedMs) ? 0 : updatedMs, dirs })
  }
  return out.sort((a, b) => a.updatedMs - b.updatedMs)
}

export function antigravityMetadataPath(home: string = userHome()): string {
  return join(home, ".gemini", "antigravity-cli", "cache", "conversation_metadata.json")
}

interface FirstInput {
  readonly text: string
  readonly timestamp: string
}
function parseFirstInput(raw: string): FirstInput | undefined {
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue
    const step = JSON.parse(line) as Step
    if (step.type !== "USER_INPUT") continue
    if (typeof step.content !== "string" || !step.created_at) return
    return { text: userText(step.content), timestamp: step.created_at }
  }
}

async function knownConversations(
  read: (file: string) => Promise<string>,
  includeUnassigned = false,
): Promise<AntigravityConversation[]> {
  const entries = parseConversationMetadata(await read(antigravityMetadataPath()).catch(() => ""))
  if (includeUnassigned && read === readTextFileBounded) {
    const known = new Set(entries.map((c) => c.id))
    const brains = await readdir(join(userHome(), ".gemini", "antigravity-cli", "brain"), {
      withFileTypes: true,
    }).catch(() => [])
    for (const brain of brains) {
      if (brain.isDirectory() && !known.has(brain.name)) entries.push({ id: brain.name, dirs: [], updatedMs: 0 })
    }
  }
  return entries
}

async function worktreeConversations(
  worktree: string,
  read: (file: string) => Promise<string>,
): Promise<AntigravityConversation[]> {
  if (!worktree) return []
  return (await knownConversations(read)).filter((c) => c.dirs.some(historyWorktree(worktree)))
}

function antigravitySessionMatcher(read: (file: string) => Promise<string>): MatchSession {
  let known: Promise<AntigravityConversation[]> | undefined
  const inputs = new Map<string, Promise<FirstInput | undefined>>()
  const prefix = read === readTextFileBounded ? transcriptPrefix : read
  const firstInput = (id: string): Promise<FirstInput | undefined> => {
    const input = inputs.get(id) ?? prefix(antigravityTranscriptPath(id)).then(parseFirstInput)
    inputs.set(id, input)
    return input
  }
  return async (worktree, origin) => {
    if (!worktree || !origin.prompt?.trim() || !origin.createdAt) return null
    const oldest = Date.parse(origin.createdAt) - START_WINDOW_MS
    known ??= knownConversations(read, true)
    const here = historyWorktree(worktree)
    const candidates = (await known).filter(
      (c) => (!c.updatedMs || c.updatedMs >= oldest) && (!c.dirs.length || c.dirs.some(here)),
    )
    return matchFirstInput(
      origin,
      candidates.map((c) => c.id),
      firstInput,
    )
  }
}

export const antigravityTranscriptPath = (id: string, home: string = userHome()): string =>
  join(home, ".gemini", "antigravity-cli", "brain", id, ".system_generated", "logs", "transcript.jsonl")

interface TranscriptFile {
  readonly path: string
  readonly encoded: boolean
}

async function transcriptFile(id: string, read: (file: string) => Promise<string>): Promise<TranscriptFile> {
  const short = antigravityTranscriptPath(id)
  const full = short.replace(/\.jsonl$/, "_full.jsonl")
  const written =
    read === readTextFileBounded
      ? await stat(full).then(
          (info) => info.isFile() && info.size > 0,
          () => false,
        )
      : Boolean(await read(full).catch(() => ""))
  return written ? { path: full, encoded: false } : { path: short, encoded: true }
}

interface Pending {
  readonly callId: string
  readonly questions?: unknown
}

interface Step {
  readonly type?: string
  readonly created_at?: string
  readonly content?: unknown
  readonly model?: unknown
  readonly tool_calls?: readonly { readonly name?: string; readonly args?: unknown }[]
}

export const ANSWER_AFTER_STOP =
  "<system-reminder>The user pressed Stop, then this turn started so that you answer their last message above.</system-reminder>"

const CUT_HANDOFF = /^<rove-handoff id="[0-9a-f-]{36}">(?![\s\S]*<\/rove-handoff)[\s\S]*?<truncated \d+ bytes>/

const requestText = (content: string): string =>
  (/<USER_REQUEST>\n?([\s\S]*?)\n?<\/USER_REQUEST>/.exec(content)?.[1] ?? content).trim()

const typedText = (text: string): string => withoutTag(text).replace(CUT_HANDOFF, "").trim()
const userText = (content: string): string => typedText(requestText(content))

const userMessages = (content: string, timestamp: string, sessionId: string): Message[] =>
  untagged({ role: "user", blocks: [{ type: "text", text: requestText(content) }], timestamp, sessionId }).flatMap(
    (message) => {
      const typed = typedText(message.blocks.map((block) => (block.type === "text" ? block.text : "")).join(""))
      return typed && typed !== ANSWER_AFTER_STOP ? [{ ...message, blocks: [{ type: "text", text: typed }] }] : []
    },
  )

interface AntigravityState {
  readonly messages: Message[]
  readonly pending: Pending[]
  gap: number
  asked?: boolean
  idle?: boolean
  woke?: boolean
}

function push(state: AntigravityState, message: Message): void {
  if (state.woke === undefined) state.gap = state.messages.length + 1
  state.messages.push(state.woke ? { ...message, scheduled: true } : message)
  state.woke = false
}

function stepAntigravity(
  line: string,
  state: AntigravityState,
  sessionId: string,
  encoded: boolean,
  at: number,
): AntigravityState {
  let step: Step
  try {
    step = JSON.parse(line) as Step
  } catch {
    return state
  }
  const timestamp = step.created_at ?? new Date(0).toISOString()
  const text = typeof step.content === "string" ? step.content : ""
  if (step.type === "USER_INPUT" && userText(text) === ANSWER_AFTER_STOP) return state
  if (step.type === "USER_INPUT" && text) {
    state.pending.length = 0
    state.asked = true
    state.idle = false
    state.woke = false
    state.messages.push(...userMessages(text, timestamp, sessionId))
  } else if (step.type === "SYSTEM_MESSAGE") {
    if (state.idle === undefined) state.gap = state.messages.length + 1
    if (state.idle) state.woke = true
    state.idle = false
  } else if (step.type === "PLANNER_RESPONSE") {
    const blocks: ContentBlock[] = text.trim() ? [{ type: "text", text }] : []
    for (const [i, call] of (step.tool_calls ?? []).entries()) {
      const callId = `at${at}.${i}`
      const args = encoded && isObject(call.args) ? decodeAntigravityArgs(call.args) : call.args
      const { name, input } = antigravityCall(String(call.name ?? "tool"), args)
      state.pending.push({ callId, questions: input.questions })
      blocks.push({ type: "tool_call", callId, name, input })
    }
    state.idle = !step.tool_calls?.length
    if (blocks.length > 0) push(state, { role: "assistant", blocks, timestamp, sessionId })
  } else if (step.type === "GENERIC") {
    const call = state.pending.shift()
    if (!call) {
      if (!state.asked) state.gap = state.messages.length + 1
      return state
    }
    const { callId, questions } = call
    const { output, message } = antigravityAnswers(questions, text)
    push(state, {
      role: "user",
      blocks: [{ type: "tool_result", callId, output, isError: false }],
      timestamp,
      sessionId,
    })
    if (message) state.messages.push(...userMessages(message, completedAt(text) ?? timestamp, sessionId))
  }
  return state
}

const completedAt = (output: string): string | null => {
  const at = Date.parse(/^Completed At: (\S+)/m.exec(output)?.[1] ?? "")
  return Number.isNaN(at) ? null : new Date(at).toISOString().replace(".000Z", "Z")
}

export const antigravityFold = (sessionId: string, encoded = true): JsonlFold<AntigravityState> => ({
  initial: () => ({ messages: [], pending: [], gap: 0 }),
  step: (line, state, at) => stepAntigravity(line, state, sessionId, encoded, at),
  messages: (state) => state.messages,
  gap: (state) => state.gap,
})

export function parseAntigravityTranscript(raw: string, sessionId: string, encoded = true): Message[] {
  const fold = antigravityFold(sessionId, encoded)
  let state = fold.initial()
  let at = 0
  for (const line of raw.split("\n")) {
    state = fold.step(line, state, at)
    at += Buffer.byteLength(line) + 1
  }
  return state.messages
}

const LAST_MESSAGES = 20

export async function writtenCallId(
  session: string,
  asked: { readonly questions: readonly { readonly question: string }[] },
): Promise<string | null> {
  const window = await antigravityHistoryReader()
    .readHistoryWindow?.(session, { limit: LAST_MESSAGES })
    .catch(() => null)
  const calls = (window?.messages ?? []).flatMap(({ blocks }) => blocks.filter((block) => block.type === "tool_call"))
  const last = calls.findLast(({ input }) => Array.isArray((input as { questions?: unknown } | null)?.questions))
  const first = (last?.input as { questions: { question?: unknown }[] } | undefined)?.questions[0]?.question
  return last && String(first ?? "").trim() === asked.questions[0]?.question ? last.callId : null
}

export function parseAntigravitySessionModel(raw: string): string | null {
  const lines = raw.split("\n")
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]
    if (!line || !line.includes('"model"') || !isJsonlLineWithinBound(line)) continue
    let step: Step
    try {
      step = JSON.parse(line) as Step
    } catch {
      continue
    }
    if (typeof step.model === "string" && step.model.trim()) return step.model.trim()
  }
  return null
}

export function antigravityHistoryReader(
  read: (file: string) => Promise<string> = readTextFileBounded,
): EngineHistoryReader {
  return {
    ...EMPTY_HISTORY,
    matchSession: (worktree, origin) => antigravitySessionMatcher(read)(worktree, origin),
    sessionMatcher: () => antigravitySessionMatcher(read),
    readHistory: async (id) => {
      const { path, encoded } = await transcriptFile(id, read)
      return parseAntigravityTranscript(await read(path).catch(() => ""), id, encoded)
    },
    ...(read === readTextFileBounded
      ? {
          readHistoryWindow: async (id: string, range: HistoryRange) => {
            const { path, encoded } = await transcriptFile(id, read)
            return readJsonlWindow(path, antigravityFold(id, encoded), range).catch((err) => {
              if ((err as NodeJS.ErrnoException).code === "ENOENT") return fullHistory([], range)
              throw err
            })
          },
        }
      : {}),
    readSessionModel: async (id) =>
      parseAntigravitySessionModel(await read((await transcriptFile(id, read)).path).catch(() => "")),
    transcriptPath: async (id) => {
      const { path } = await transcriptFile(id, read)
      const written =
        read === readTextFileBounded
          ? await stat(path).then(
              (info) => info.isFile() && info.size > 0,
              () => false,
            )
          : Boolean(await read(path).catch(() => ""))
      return written ? path : null
    },
    listSessionIdsForWorktree: async (worktree) => (await worktreeConversations(worktree, read)).map((c) => c.id),
    latestTranscriptMtimeForWorktree: async (worktree) =>
      (await worktreeConversations(worktree, read)).at(-1)?.updatedMs ?? 0,
  }
}
