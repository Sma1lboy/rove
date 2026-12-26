import { readFileSync, renameSync, writeFileSync } from "node:fs"
import { saysQuiet, withoutEngineNotes, withoutQuietLine } from "@sma1lboy/rove-core/bots/quiet.ts"
import { BOT_CHECKIN, BOT_WAKE } from "@sma1lboy/rove-core/bots/store.ts"
import { cardsAsText } from "@sma1lboy/rove-core/cards/cards.ts"
import { clippedMarkdownAsPlain, markdownAsPlain } from "@sma1lboy/rove-core/lib/pure/display/markdown-plain.ts"
import { readTabsSnapshot } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import { runsBot } from "@sma1lboy/rove-daemon/daemon/contracts/bot-rows.ts"
import { canonicalEngineTab } from "@sma1lboy/rove-daemon/daemon/stores/engine-tabs.ts"
import { readBridgeOutput } from "../ops/session/insight.ts"
import type { BridgeApi } from "../ops/types.ts"
import type { RoveOps } from "../rove-ops.ts"
import type { BotSaid, TaskRow, TasksPayload } from "../transport/protocol.ts"

type Block = { readonly type?: string; readonly text?: string }
export type TailMessage = {
  readonly role?: string
  readonly blocks?: readonly Block[]
  readonly via?: unknown
}
export type Tail = { readonly session: string; readonly messages: readonly TailMessage[]; readonly older?: string }
export type EngineTab = { readonly id: string; readonly sessionId?: string }
export type ReadTail = (taskId: string, tab: EngineTab, older?: string) => Promise<Tail | null>
export type EngineTabOf = (taskId: string) => Promise<EngineTab | undefined>

export const BOT_TAIL = 6
const BACK_PAGE = 20
const BACK_PAGES = 3
const SAID_CHARS = 200
const SAID_BUDGET = SAID_CHARS * 16
const READ_MS = 5000
const RETRIES = 3

const ROVE_NOTICE = /^\[ROVE [A-Z]+\b/
const ROVE_MARKER = /^\s*\[Rove (mod|inbox) \S+ [a-f0-9-]+\]/
const RECHECK_MS = 2000
const TAG_BLOCK = /^<([a-z][a-z0-9]*(?:-[a-z0-9]+)+)>[\s\S]*<\/\1>$/
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" })

const textOf = (message: TailMessage): string =>
  (message.blocks ?? [])
    .flatMap((block) => (block.type === "text" && block.text?.trim() ? [block.text] : []))
    .join(" ")
    .trim()
const hidden = (text: string): boolean => text.startsWith(BOT_WAKE) || text.includes(BOT_CHECKIN)

type Seen = { readonly text: string; readonly you?: true }

function forwarded(via: unknown): Seen | null {
  const v = via as { text?: unknown; sender?: unknown; owner?: unknown } | null
  const text = typeof v?.text === "string" ? v.text.trim() : ""
  if (!text) return null
  return v?.owner === true ? { text, you: true } : { text }
}

function shown(message: TailMessage): Seen | null {
  if (message.via !== undefined) return message.role === "user" ? forwarded(message.via) : null
  const text = textOf(message)
  if (!text) return null
  if (message.role === "assistant") return saysQuiet(text) ? null : { text: withoutQuietLine(text) }
  if (message.role !== "user") return null
  const own = withoutEngineNotes(text)
  return !own || hidden(own) || ROVE_NOTICE.test(own) || ROVE_MARKER.test(own) || TAG_BLOCK.test(own)
    ? null
    : { text: own, you: true }
}

function clip(text: string): string {
  const flat = markdownAsPlain(cardsAsText(text), SAID_BUDGET).replace(/\s+/g, " ").trim()
  let count = 0
  for (const part of graphemes.segment(flat)) {
    if (++count === SAID_CHARS) return `${flat.slice(0, part.index)}…`
  }
  return flat
}

export function botSaidOf(messages: readonly TailMessage[]): BotSaid {
  const lastAsk = messages.findLastIndex(
    (m) => m.role === "user" && (m.via !== undefined || withoutEngineNotes(textOf(m)) !== ""),
  )
  const last = messages.findLastIndex((m) => shown(m) !== null)
  const asked = messages[lastAsk]
  const quiet =
    asked && asked.via === undefined && hidden(withoutEngineNotes(textOf(asked))) ? { quiet: true as const } : {}
  const said = messages[last]
  const seen = said ? shown(said) : null
  if (!said || seen === null) return quiet
  return {
    text: clip(seen.text),
    ...(seen.you
      ? { from: "you" as const }
      : said.role === "assistant" && last > lastAsk
        ? { fresh: true as const }
        : {}),
    ...quiet,
  }
}

const isLocalBot = (row: TaskRow): boolean => runsBot(row.connector) && !row.machine && !row.archived

type Line = { readonly engine: string; readonly session: string; readonly said: BotSaid; readonly plain?: true }
type Known = Line & { key: string }
export type LineStore = { load(): Record<string, Line>; save(lines: Record<string, Line>): void }

export function fileLineStore(path: string): LineStore {
  return {
    load: () => {
      try {
        const got: unknown = JSON.parse(readFileSync(path, "utf8"))
        return got && typeof got === "object" && !Array.isArray(got) ? (got as Record<string, Line>) : {}
      } catch {
        return {}
      }
    },
    save: (lines) => {
      try {
        writeFileSync(`${path}.tmp`, JSON.stringify(lines), { mode: 0o600 })
        renameSync(`${path}.tmp`, path)
      } catch {}
    },
  }
}
const plainLine = (line: Line): Line =>
  line.plain || !line.said?.text
    ? line
    : { ...line, said: { ...line.said, text: clippedMarkdownAsPlain(line.said.text) }, plain: true }
type Want = { key: string; tries: number; rechecked?: true }
const settled = ({ fresh: _, ...said }: BotSaid): BotSaid => said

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
  { store, recheckMs = RECHECK_MS }: { store?: LineStore; recheckMs?: number } = {},
): () => Promise<TasksPayload> {
  const known = new Map<string, Known>()
  const last = new Map<string, Line>(Object.entries(store?.load() ?? {}).map(([id, line]) => [id, plainLine(line)]))
  const keep = (id: string, line: Line | null) => {
    const before = JSON.stringify(last.get(id) ?? null)
    if (line) last.set(id, line)
    else last.delete(id)
    if (JSON.stringify(line) !== before) store?.save(Object.fromEntries(last))
  }
  const sameLine = (id: string, engine: string, session: string | undefined): Line | null => {
    const prev = last.get(id)
    return session && prev?.session === session && prev.engine === engine ? prev : null
  }
  const wanted = new Map<string, Want>()
  let queue: Promise<void> = Promise.resolve()
  const fetch = (id: string, want: Want) => {
    queue = queue.then(async () => {
      if (wanted.get(id) !== want) return
      const engine = want.key.split("|")[0] ?? ""
      const tab = await late(engineTabOf(id))
      if (wanted.get(id) !== want) return
      const kept = sameLine(id, engine, tab?.sessionId)
      if (kept && known.get(id)?.key !== want.key) {
        known.set(id, { ...kept, said: settled(kept.said), key: want.key })
        changed()
      }
      const got = tab && wanted.get(id) === want ? await late(readTail(id, tab)) : null
      if (wanted.get(id) !== want) return
      const tail = got && (!tab?.sessionId || got.session === tab.sessionId) ? got : null
      if (!tail) {
        want.tries++
        if (want.tries < RETRIES) fetch(id, want)
        return
      }
      let seen = tail.messages
      let said = botSaidOf(seen)
      let older = tail.older
      for (let pages = 0; tab && !said.text && older && pages < BACK_PAGES; pages++) {
        const page = await late(readTail(id, tab, older))
        if (wanted.get(id) !== want) return
        if (!page || page.session !== tail.session) break
        seen = [...page.messages, ...seen]
        said = botSaidOf(seen)
        older = page.older
      }
      const prev = sameLine(id, engine, tail.session)
      if (!said.text && older && prev?.said.text) said = { ...settled(prev.said), ...(said.quiet && { quiet: true }) }
      const line: Line = { engine, session: tail.session, said, plain: true }
      known.set(id, { ...line, key: want.key })
      keep(id, tail.session && said.text ? line : null)
      changed()
      if (!want.rechecked) {
        want.rechecked = true
        setTimeout(() => fetch(id, want), recheckMs).unref?.()
      }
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
    for (const id of last.keys()) if (!live.has(id)) keep(id, null)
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
  readTail: (taskId, tab, older) =>
    readBridgeOutput<{ history?: { sessionId?: string; messages?: TailMessage[] }; olderCursor?: string | null }>(api, {
      taskId,
      ...(tab.sessionId ? { tab: tab.id } : {}),
      ...(older ? { cursor: older } : { source: "history" as const }),
      limit: older ? BACK_PAGE : BOT_TAIL,
    }).then((got) =>
      got.history
        ? {
            session: got.history.sessionId ?? "",
            messages: got.history.messages ?? [],
            ...(got.olderCursor ? { older: got.olderCursor } : {}),
          }
        : null,
    ),
  engineTabOf: async (taskId) => {
    const saved = canonicalEngineTab(readTabsSnapshot(taskId)?.tabs ?? [])
    if (saved?.kind === "engine") return { id: saved.id, ...(saved.sessionId ? { sessionId: saved.sessionId } : {}) }
    const id = (await ops.tabs(taskId)).find((tab) => tab.kind === "engine")?.id
    return id ? { id } : undefined
  },
})
