import { screenChatParser } from "@sma1lboy/rove-core/engine/screen/screen-chat.ts"
import { screenRows } from "@sma1lboy/rove-core/engine/screen/screen-rows.ts"
import type {
  ScreenBlock,
  ScreenChat,
  ScreenInline,
  ScreenMode,
  ScreenPart,
  ScreenRow,
} from "@sma1lboy/rove-core/types/screen-chat.ts"
import { useEffect, useRef, useState } from "react"
import type { AppModel } from "../model.ts"
import { openingWords } from "../new-session/opening-session.ts"
import { useNarrow } from "../shell/layout.ts"
import { createStore, useSelector, useStore } from "../store.ts"
import { liveGhosttyScreen } from "../terminal/desktop/desktop-ghostty-pool.ts"
import { streamHeld } from "../terminal/stream/stream-hold.ts"
import { type TermHandle, engineTabId, streamKey } from "../terminal/term-contract.ts"
import { liveHandle } from "../terminal/term-pool.ts"
import { liveKey } from "./headless-live.ts"
import { asksTerminal, useAnswerSeen } from "./live/asks-terminal.ts"
import { HOLD_MS, createBusyHold } from "./live/busy-hold.ts"
import { engineStarting, useEngineStarting } from "./live/engine-start.ts"
import { counted } from "./live/step-brief.ts"
import { type Pace, nextPace } from "./live/typing-pace.ts"
import { type WatchedScreen, watchScreen } from "./live/watched-screen.ts"
import { outbox } from "./outbox-store.ts"
import { type Entry, type Notice, type ToolLine, parseNotice } from "./transcript-data.ts"

export const CODEX_SHOW = { output: true, edits: true }
const FRAME_MS = 16
const READ_MS = 80
const FIND_MS = 500
const KEY_CHARS = 40
const KEY_MIN = 8
const LOOK_BACK = 40
const SHORT_BACK = 8

const LINK_TARGET = /\]\([^()\s]*\)/g

const letters = (text: string): string => text.replace(/[^\p{L}\p{N}]+/gu, "").toLowerCase()

export function blockNotice(block: ScreenBlock): Notice | null {
  if (block.kind !== "user") return null
  const notice = parseNotice(block.parts.map(partText).join("\n\n"))
  return notice?.rove && notice.details ? notice : null
}

function blockKey(block: ScreenBlock): string {
  if (block.kind !== "user" && block.kind !== "text") return ""
  const notice = blockNotice(block)
  if (notice) return letters(notice.details).slice(0, KEY_CHARS)
  let key = ""
  for (const part of block.parts) {
    key += letters(`${key && part.kind === "item" ? part.marker : ""}${partText(part)}`)
    if (key.length >= KEY_MIN) break
  }
  return key.slice(0, KEY_CHARS)
}

function entryOf(entries: readonly Entry[], block: ScreenBlock): Entry | undefined {
  const key = blockKey(block)
  if (key === "") return undefined
  const role = blockNotice(block) ? "system" : block.kind === "user" ? "user" : "assistant"
  const text = (entry: Entry): string =>
    letters(role === "system" ? (entry.notice?.details ?? "") : entry.text.replace(LINK_TARGET, "]"))
  const long = key.length >= KEY_MIN
  return entries
    .slice(long ? -LOOK_BACK : -SHORT_BACK)
    .reverse()
    .find((entry) => entry.role === role && (long ? text(entry).includes(key) : text(entry) === key))
}

export interface NoteDetail {
  readonly thoughts: readonly string[]
  readonly tools: readonly ToolLine[]
}

function noteCount(text: string): number {
  let count = 0
  for (const clause of text.split(/[,·]/)) {
    if (/^\s*th(?:ought|inking)\b|failed/i.test(clause) || clause.trim() === "") continue
    count += Number(clause.match(/\d+/)?.[0] ?? 1)
  }
  return count
}

export function countingText(block: ScreenBlock): string | undefined {
  if (block.kind === "note") return block.text
  return block.kind === "tool" && block.name === "" && counted(block.arg) ? block.arg : undefined
}

export function noteDetails(
  raw: readonly Entry[],
  thoughts: ReadonlyMap<number, { readonly text: string }>,
  blocks: readonly ScreenBlock[],
): ReadonlyMap<number, NoteDetail> {
  const out = new Map<number, NoteDetail>()
  const anchors = blocks.map((block) =>
    block.kind === "user" || (block.kind === "text" && !block.partial) ? entryOf(raw, block)?.index : undefined,
  )
  let b = 0
  while (b < blocks.length) {
    const lo = anchors[b]
    if (lo === undefined) {
      b++
      continue
    }
    let end = b + 1
    while (end < blocks.length && anchors[end] === undefined) end++
    const hi = anchors[end] ?? Number.POSITIVE_INFINITY
    const between = raw.filter((entry) => entry.index > lo && entry.index < hi)
    const tools = between.flatMap((entry) => entry.tools)
    const thought = [...thoughts].filter(([index]) => index > lo && index < hi).map(([, t]) => t.text)
    const notes = []
    for (let i = b + 1; i < end; i++) if (countingText(blocks[i] as ScreenBlock) !== undefined) notes.push(i)
    let at = 0
    for (let i = b + 1; i < end; i++) {
      const block = blocks[i] as ScreenBlock
      const text = countingText(block)
      if (block.kind === "tool" && text === undefined) at++
      if (text === undefined) continue
      const last = i === notes.at(-1)
      const later = blocks.slice(i + 1, end).filter((next) => next.kind === "tool" && !countingText(next)).length
      const rest = Math.max(0, tools.length - at - later)
      const take = last ? (counted(text)?.steps ?? rest) : noteCount(text)
      out.set(i, {
        thoughts: i === notes[0] && /th(?:ought|inking)/i.test(text) ? thought : [],
        tools: tools.slice(at, at + take),
      })
      at += take
    }
    b = end
  }
  return out
}

export function liveTail(
  entries: readonly Entry[],
  blocks: readonly ScreenBlock[],
  appendOnly = false,
): { from: number | null; blocks: readonly ScreenBlock[] } {
  const whole = (block: ScreenBlock) => block.kind === "user" || (block.kind === "text" && !block.partial)
  const saved = appendOnly ? entries.slice(entries.map((entry) => entry.role).lastIndexOf("user") + 1) : entries
  for (const [i, block] of blocks.entries()) {
    const same = whole(block) ? entryOf(saved, block) : undefined
    if (appendOnly && same) return { from: null, blocks: [] }
    if (same) return { from: same.index, blocks: blocks.slice(i) }
  }
  const start = blocks.findIndex(whole)
  if (start !== -1) return { from: null, blocks: blocks.slice(start) }
  const last = blocks.at(-1)
  return { from: null, blocks: last?.kind === "tool" && last.state === "running" ? [last] : [] }
}

export const screenIsLive = (chat: ScreenChat): boolean =>
  chat.working || chat.menu !== null || chat.blocks.some((block) => block.kind === "user" && block.queued)

const inlineText = (inline: readonly ScreenInline[]): string => inline.map((piece) => piece.text).join("")
const partText = (part: ScreenPart): string =>
  part.kind === "code"
    ? part.lines.join("\n")
    : part.kind === "table"
      ? part.rows.map((row) => row.map(inlineText).join("")).join("")
      : inlineText(part.inline)

export function replyText(blocks: readonly ScreenBlock[]): string {
  const out: string[] = []
  for (const block of blocks) {
    if (block.kind !== "text") continue
    for (const part of block.parts) out.push(partText(part))
  }
  return out.join("")
}

const ANCHOR_CHARS = [48, 24, 12]

export function appended(prev: string, next: string, unknown = 0): number {
  if (prev === "") return next.length
  for (const size of ANCHOR_CHARS) {
    const anchor = prev.slice(-size)
    const at = next.lastIndexOf(anchor)
    if (at !== -1) return next.length - (at + anchor.length)
  }
  return unknown
}

const CJK_CHARS = "\\u2E80-\\u9FFF\\u3000-\\u303F\\uFF00-\\uFFEF"
const WORD = new RegExp(`[${CJK_CHARS}]|[^\\s${CJK_CHARS}]+\\s*|\\s+`, "g")

export const splitWords = (text: string): string[] => text.match(WORD) ?? []

function wordFloor(text: string, limit: number): number {
  let at = 0
  for (const word of splitWords(text)) {
    if (at + word.length > limit) break
    at += word.length
  }
  return at
}

function cutInline(inline: readonly ScreenInline[], room: number): ScreenInline[] {
  const out: ScreenInline[] = []
  let left = room
  for (const piece of inline) {
    if (left <= 0) break
    const keep = piece.text.length <= left ? piece.text.length : wordFloor(piece.text, left)
    if (keep > 0) out.push(keep === piece.text.length ? piece : { ...piece, text: piece.text.slice(0, keep) })
    left -= piece.text.length
  }
  return out
}

export function typedBlocks(blocks: readonly ScreenBlock[], hidden: number): readonly ScreenBlock[] {
  if (hidden <= 0) return blocks
  let room = replyText(blocks).length - hidden
  const out: ScreenBlock[] = []
  for (const block of blocks) {
    if (block.kind !== "text") {
      out.push(block)
      continue
    }
    const parts: ScreenPart[] = []
    for (const part of block.parts) {
      const size = partText(part).length
      if (size <= room) parts.push(part)
      else if (room > 0 && part.kind === "code")
        parts.push({ kind: "code", lines: part.lines.join("\n").slice(0, room).split("\n") })
      else if (room > 0 && part.kind !== "table" && part.kind !== "code") {
        const inline = cutInline(part.inline, room)
        if (inline.length > 0) parts.push({ ...part, inline })
      }
      room -= size
      if (room <= 0) break
    }
    if (parts.length > 0) out.push({ ...block, parts })
    if (room <= 0) return out
  }
  return out
}

export type LiveInline = ScreenInline & { readonly fresh?: true }

export function freshBlocks(blocks: readonly ScreenBlock[], fresh: number): readonly ScreenBlock[] {
  if (fresh <= 0) return blocks
  let left = fresh
  const out = [...blocks]
  for (let b = out.length - 1; b >= 0 && left > 0; b--) {
    const block = out[b] as ScreenBlock
    if (block.kind !== "text") continue
    const parts = [...block.parts]
    for (let p = parts.length - 1; p >= 0 && left > 0; p--) {
      const part = parts[p] as ScreenPart
      if (part.kind === "code" || part.kind === "table") {
        left -= partText(part).length
        continue
      }
      const inline: LiveInline[] = [...part.inline]
      for (let k = inline.length - 1; k >= 0 && left > 0; k--) {
        const piece = inline[k] as ScreenInline
        const from = piece.text.length <= left ? 0 : wordFloor(piece.text, piece.text.length - left)
        const head = piece.text.slice(0, from)
        inline.splice(k, 1, ...(head ? [{ ...piece, text: head }] : []), {
          ...piece,
          text: piece.text.slice(from),
          fresh: true,
        })
        left -= piece.text.length
      }
      parts[p] = { ...part, inline }
    }
    out[b] = { ...block, parts }
  }
  return out
}

const FRESH_MS = 220

export function useTyped(blocks: readonly ScreenBlock[]): readonly ScreenBlock[] {
  const text = replyText(blocks)
  const seen = useRef<string | null>(null)
  const said = useRef("")
  const hidden = useRef(0)
  const pace = useRef<Pace | null>(null)
  const steps = useRef<{ at: number; chars: number }[]>([])
  const [, redraw] = useState(0)
  if (seen.current !== text) {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    const more = seen.current === "" ? appended(said.current, text, text.length) : appended(seen.current ?? text, text)
    hidden.current = seen.current === null || still ? 0 : Math.min(text.length, hidden.current + more)
    pace.current = nextPace(pace.current, hidden.current, performance.now())
    seen.current = text
    if (text !== "") said.current = text
  }
  const moving = hidden.current > 0 || steps.current.length > 0
  useEffect(() => {
    if (!moving) return
    let last = performance.now()
    let frame = requestAnimationFrame(function tick(now) {
      const ms = now - last
      last = now
      if (hidden.current > 0) {
        const chars = Math.min(hidden.current, Math.max(1, Math.round(((pace.current?.cps ?? 0) * ms) / 1000)))
        hidden.current -= chars
        steps.current.push({ at: now, chars })
      }
      steps.current = steps.current.filter((step) => now - step.at < FRESH_MS)
      redraw((n) => n + 1)
      if (hidden.current > 0 || steps.current.length > 0) frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [moving])
  const fresh = steps.current.reduce((sum, step) => sum + step.chars, 0)
  return freshBlocks(typedBlocks(blocks, hidden.current), fresh)
}

const openedStarting = new Set<string>()

type Sessions = Pick<AppModel, "tabs" | "tasks">

const chatTab = (model: Sessions, taskId: string, picked: string | null) => {
  const engines = model.tabs.get()[taskId]?.filter((row) => row.kind === "engine")
  return engines?.find((row) => row.id === picked) ?? engines?.[0]
}

export function chatReadable(model: Sessions, taskId: string, picked: string | null): boolean {
  const tab = chatTab(model, taskId, picked)
  if (!tab) return false
  const engine = model.tasks.get()?.tasks.find((row) => row.id === taskId)?.engine
  const key = liveKey(taskId, tab.id)
  const unsent = outbox.get()[key]?.length
  const opening = !tab.exit && taskId in openingWords.get()
  if (engineStarting(key, tab)) openedStarting.add(key)
  else if (tab.engineAlive !== false || !tab.exit?.failure) openedStarting.delete(key)
  if (tab.engineAlive === false && !openedStarting.has(key) && !unsent && !opening) return false
  const asks = asksTerminal.get()[taskId]
  if (asks === "asks" || (asks === "unread" && !unsent)) return false
  return screenChatParser(tab.engineProtocol ?? engine?.protocol ?? engine?.id ?? undefined) !== null
}

export function useChatReadable(model: AppModel, taskId: string | undefined): boolean {
  useStore(model.tabs)
  useStore(model.tasks)
  useStore(asksTerminal)
  useStore(outbox)
  useStore(openingWords)
  const picked = useStore(model.selection).tabId
  const tab = chatTab(model, taskId ?? "", picked)
  useEngineStarting(liveKey(taskId ?? "", tab?.id ?? ""), tab)
  useAnswerSeen(model, taskId)
  return taskId !== undefined && chatReadable(model, taskId, picked)
}

export function useEngineTab(model: AppModel, taskId: string): string | undefined {
  const tabs = useStore(model.tabs)[taskId]
  const selection = useStore(model.selection)
  return engineTabId(tabs, selection.taskId === taskId ? selection.tabId : null)
}

export interface ScreenFacts {
  readonly mode?: ScreenMode
  readonly draft: string
  readonly working: boolean
  readonly queued: number
}
export const screenFacts = createStore<Readonly<Record<string, ScreenFacts>>>({})

export function hasLiveScreen(model: AppModel, taskId: string, tabId: string): boolean {
  const stream = streamKey(taskId, tabId)
  return liveHandle(model.client, stream) !== null || liveGhosttyScreen(stream) !== null
}

export type LiveScreen = ScreenChat & { readonly settling?: true }

type ScreenSource = TermHandle | NonNullable<TermHandle["screen"]>

function isTermHandle(source: ScreenSource): source is TermHandle {
  return "term" in source
}

export function useScreenChat(
  model: AppModel,
  taskId: string,
  tabId: string | undefined,
  protocol: string | undefined,
  on: boolean,
): LiveScreen | null {
  const [chat, setChat] = useState<LiveScreen | null>(null)
  const narrow = useNarrow()
  const alive = useSelector(
    model.tabs,
    (tabs) => tabs[taskId]?.some((tab) => tab.id === tabId && tab.engineAlive === true) === true,
  )
  useEffect(() => {
    const parse = screenChatParser(protocol)
    if (!on || !parse || !tabId) {
      setChat(null)
      return
    }
    let source: ScreenSource | null = null
    let watched: WatchedScreen | null = null
    let gone = false
    let written: { dispose(): void } | null = null
    let timer: number | null = null
    let shown = ""
    let lastRead = 0
    let replied: readonly ScreenBlock[] = []
    let settle: number | null = null
    const hold = createBusyHold()
    const read = () => {
      if (timer !== null) window.clearTimeout(timer)
      timer = null
      lastRead = performance.now()
      const from = source
      if (!from) return
      const asyncScreen = isTermHandle(from) ? from.screen : from
      if (!asyncScreen) return show(screenRows((from as TermHandle).term))
      void asyncScreen.read().then(
        (rows) => {
          if (!gone && from === source) show(rows)
        },
        () => {},
      )
    }
    const show = (rows: ScreenRow[]) => {
      const parsed = parse(rows)
      const at = `${taskId}/${tabId}`
      const was = screenFacts.get()[at]
      const now: ScreenFacts = {
        mode: parsed.mode ?? was?.mode,
        draft: parsed.draft ?? "",
        working: parsed.working,
        queued: parsed.blocks.filter((block) => block.kind === "user" && block.queued).length,
      }
      if (
        was?.mode !== now.mode ||
        was?.draft !== now.draft ||
        was?.working !== now.working ||
        was?.queued !== now.queued
      )
        screenFacts.set({ ...screenFacts.get(), [at]: now })
      const held = hold.saw(parsed.working, JSON.stringify(parsed.blocks), performance.now())
      const waiting = !parsed.working && (held.working || held.settling)
      if (settle !== null) window.clearTimeout(settle)
      settle = waiting ? window.setTimeout(read, HOLD_MS) : null
      if (!waiting || parsed.blocks.length > 0) replied = parsed.blocks
      const next: LiveScreen = {
        ...parsed,
        working: held.working,
        blocks: replied,
        ...(held.settling ? { settling: true as const } : {}),
      }
      const json = JSON.stringify(next)
      if (json === shown) return
      shown = json
      setChat(next)
    }
    const find = () => {
      const stream = streamKey(taskId, tabId)
      const shut = narrow && !streamHeld(model.client, stream)
      if (shut && alive) watched ??= watchScreen(model.client, taskId, tabId)
      const found: ScreenSource | null =
        watched ?? (shut ? null : liveHandle(model.client, stream)) ?? liveGhosttyScreen(stream)
      if (found === source) return
      written?.dispose()
      source = found
      const later = () => {
        timer ??= window.setTimeout(read, Math.max(FRAME_MS, READ_MS - (performance.now() - lastRead)))
      }
      if (!found) written = null
      else if (isTermHandle(found))
        written = found.screen ? found.screen.onWrite(later) : found.term.onWriteParsed(later)
      else written = found.onWrite(later)
      read()
    }
    find()
    const finder = window.setInterval(find, FIND_MS)
    const offEvents = model.client.on("engine.event", (raw) => {
      const event = raw as { taskId?: unknown; tabId?: unknown; kind?: unknown }
      if (event.taskId !== taskId || (event.tabId !== undefined && event.tabId !== tabId)) return
      hold.heard(String(event.kind), performance.now())
      read()
    })
    return () => {
      gone = true
      window.clearInterval(finder)
      offEvents()
      if (timer !== null) window.clearTimeout(timer)
      if (settle !== null) window.clearTimeout(settle)
      written?.dispose()
      watched?.dispose()
    }
  }, [model, taskId, tabId, protocol, on, narrow, alive])
  return chat
}
