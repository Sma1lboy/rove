import { BOT_CHECKIN, BOT_CONNECTOR, BOT_QUIET, BOT_WAKE } from "@sma1lboy/rove-core/bots/store.ts"
import { cardsAsText } from "@sma1lboy/rove-core/cards/cards.ts"
import { readTabsSnapshot } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import { canonicalEngineTab } from "@sma1lboy/rove-daemon/daemon/engine-tabs"
import { flag } from "../ops/args.ts"
import type { BridgeApi } from "../ops/types.ts"
import type { RoveOps } from "../rove-ops.ts"
import type { BotSaid, TaskRow, TasksPayload } from "../transport/protocol.ts"

type Block = { readonly type?: string; readonly text?: string }
export type TailMessage = {
  readonly role?: string
  readonly blocks?: readonly Block[]
  readonly via?: unknown
}
export type Tail = { readonly session: string; readonly messages: readonly TailMessage[] }
export type EngineTab = { readonly id: string; readonly sessionId?: string }
export type ReadTail = (taskId: string, tab: EngineTab) => Promise<Tail | null>
export type EngineTabOf = (taskId: string) => Promise<EngineTab | undefined>

export const BOT_TAIL = 6
const SAID_CHARS = 200
const READ_MS = 5000
const RETRIES = 3

const ROVE_NOTICE = /^\[ROVE [A-Z]+\b/
const TAG_BLOCK = /^<([a-z][a-z0-9]*(?:-[a-z0-9]+)+)>[\s\S]*<\/\1>$/
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" })

const textOf = (message: TailMessage): string =>
  (message.blocks ?? [])
    .flatMap((block) => (block.type === "text" && block.text?.trim() ? [block.text] : []))
    .join(" ")
    .trim()
const hidden = (text: string): boolean => text.startsWith(BOT_WAKE) || text.includes(BOT_CHECKIN)

function shown(message: TailMessage): string | null {
  if (message.via) return null
  const text = textOf(message)
  if (!text) return null
  if (message.role === "assistant") return text === BOT_QUIET ? null : text
  if (message.role !== "user") return null
  return hidden(text) || ROVE_NOTICE.test(text) || TAG_BLOCK.test(text) ? null : text
}

function clip(text: string): string {
  const flat = cardsAsText(text).replace(/\s+/g, " ").trim()
  let count = 0
  for (const part of graphemes.segment(flat)) {
    if (++count === SAID_CHARS) return `${flat.slice(0, part.index)}…`
  }
  return flat
}

export function botSaidOf(messages: readonly TailMessage[]): BotSaid {
  const lastAsk = messages.findLastIndex((m) => m.role === "user" && (m.via !== undefined || textOf(m) !== ""))
  const last = messages.findLastIndex((m) => shown(m) !== null)
  const asked = messages[lastAsk]
  const quiet = asked && asked.via === undefined && hidden(textOf(asked)) ? { quiet: true as const } : {}
  const said = messages[last]
  const text = said ? shown(said) : null
  if (!said || text === null) return quiet
  return {
    text: clip(text),
    ...(said.role === "user" ? { from: "you" as const } : last > lastAsk ? { fresh: true as const } : {}),
    ...quiet,
  }
}

const isLocalBot = (row: TaskRow): boolean => row.connector === BOT_CONNECTOR && !row.machine && !row.archived

type Known = { key: string; said: BotSaid }
type Want = { key: string; tries: number }

const late = <T>(work: Promise<T>): Promise<T | null> => {
  let timer: ReturnType<typeof setTimeout> | undefined
  const stop = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), READ_MS)
  })
  return Promise.race([work, stop])
    .catch(() => null)
    .finally(() => clearTimeout(timer))
}

export function withBotSaid(
  read: () => Promise<TasksPayload>,
  readTail: ReadTail,
  engineTabOf: EngineTabOf,
  changed: () => void,
): () => Promise<TasksPayload> {
  const known = new Map<string, Known>()
  const wanted = new Map<string, Want>()
  let queue: Promise<void> = Promise.resolve()
  const fetch = (id: string, want: Want) => {
    queue = queue.then(async () => {
      if (wanted.get(id) !== want) return
      const tab = await late(engineTabOf(id))
      if (wanted.get(id) !== want) return
      const got = tab && wanted.get(id) === want ? await late(readTail(id, tab)) : null
      if (wanted.get(id) !== want) return
      const tail = got && (!tab?.sessionId || got.session === tab.sessionId) ? got : null
      if (!tail) {
        want.tries++
        if (want.tries < RETRIES) fetch(id, want)
        return
      }
      known.set(id, { key: want.key, said: botSaidOf(tail.messages) })
      changed()
    })
  }
  const serve = (id: string): BotSaid | undefined => {
    const have = known.get(id)
    return have && have.key === wanted.get(id)?.key ? have.said : undefined
  }
  return async () => {
    const payload = await read()
    const bots = payload.tasks.filter(isLocalBot)
    const live = new Set(bots.map((row) => row.id))
    for (const id of [...wanted.keys()]) {
      if (live.has(id)) continue
      wanted.delete(id)
      known.delete(id)
    }
    if (bots.length === 0) return payload
    for (const row of bots) {
      const key = [row.engine?.id ?? "", row.rowStatus?.kind ?? "", row.rowStatus?.since ?? 0].join("|")
      if (wanted.get(row.id)?.key === key) continue
      const want = { key, tries: 0 }
      wanted.set(row.id, want)
      fetch(row.id, want)
    }
    return {
      ...payload,
      tasks: payload.tasks.map((row) => {
        const said = live.has(row.id) ? serve(row.id) : undefined
        return said && (said.text || said.quiet) ? { ...row, botSaid: said } : row
      }),
    }
  }
}

export const botTails = (api: BridgeApi, ops: RoveOps): { readTail: ReadTail; engineTabOf: EngineTabOf } => ({
  readTail: (taskId, tab) =>
    api
      .verb<{ history?: { sessionId?: string; messages?: TailMessage[] } }>("read-output", [
        flag("task-id", taskId),
        ...(tab.sessionId ? [flag("tab", tab.id)] : []),
        flag("source", "history"),
        flag("limit", BOT_TAIL),
      ])
      .then((got) =>
        got.history ? { session: got.history.sessionId ?? "", messages: got.history.messages ?? [] } : null,
      ),
  engineTabOf: async (taskId) => {
    const saved = canonicalEngineTab(readTabsSnapshot(taskId)?.tabs ?? [])
    if (saved?.kind === "engine") return { id: saved.id, ...(saved.sessionId ? { sessionId: saved.sessionId } : {}) }
    const id = (await ops.tabs(taskId)).find((tab) => tab.kind === "engine")?.id
    return id ? { id } : undefined
  },
})
