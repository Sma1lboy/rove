import { type BotReaction, landReactions, readReactions } from "@sma1lboy/rove-core/cards/react.ts"
import type { HeadlessLive } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { useMemo, useRef } from "react"
import { botHidden } from "../bots/bots.ts"
import { useSelector } from "../store.ts"
import { headlessLive, liveKey } from "./headless-live.ts"
import type { Entry, Transcript } from "./transcript-data.ts"

const FROM_ROVE = /^(peer|report|worker|routine)$/

function asks(entry: Entry): "owner" | "other" | undefined {
  if (entry.notice) return FROM_ROVE.test(entry.notice.rove ?? "") ? "other" : undefined
  if (entry.role !== "user" || entry.interrupted) return undefined
  const owners = !entry.scheduled && !botHidden(entry) && (entry.via ? entry.via.owner : true)
  return owners ? "owner" : "other"
}

const HIDDEN = /\[react|<rove-message/

const READ = new WeakMap<Entry, Entry>()
const CHATS = new WeakMap<Transcript, Transcript>()

function readEntry(entry: Entry): Entry {
  if (entry.role !== "assistant" || !HIDDEN.test(entry.text)) return entry
  const known = READ.get(entry)
  if (known) return known
  const read = readReactions(entry.text)
  const next = read.text === entry.text ? entry : { ...entry, text: read.text, reacts: read.reacts }
  READ.set(entry, next)
  return next
}

export function withReactions(transcript: Transcript): Transcript {
  const known = CHATS.get(transcript)
  if (known) return known
  const entries = transcript.entries.map(readEntry)
  const next = entries.some((entry, i) => entry !== transcript.entries[i]) ? { ...transcript, entries } : transcript
  CHATS.set(transcript, next)
  return next
}

export function ownerReactions(transcript: Transcript | undefined): ReadonlyMap<number, BotReaction> {
  return landReactions(
    (transcript?.entries ?? []).map((entry) => ({
      index: entry.index,
      asks: asks(entry),
      text: entry.text,
      tag: entry.tag,
      said: entry.role === "assistant" && entry.text.trim() !== "",
      reacts: entry.reacts,
    })),
  )
}

export function comingReactions(
  transcript: Transcript | undefined,
  reacts: HeadlessLive["reacts"],
): ReadonlyMap<number, BotReaction | ""> {
  const coming = new Map<number, BotReaction | "">()
  for (const react of reacts ?? []) {
    const entry = react.to && transcript?.entries.filter((one) => one.tag === react.to && asks(one) === "owner").at(-1)
    if (entry) coming.set(entry.index, react.emoji)
  }
  return coming
}

const NONE: ReadonlyMap<number, BotReaction> = new Map()

export function useReactions(
  on: boolean,
  taskId: string,
  tabId: string,
  transcript: Transcript | undefined,
): ReadonlyMap<number, BotReaction> {
  const key = liveKey(taskId, tabId)
  const landed = useMemo(() => (on ? ownerReactions(transcript) : NONE), [on, transcript])
  const reacts = useSelector(headlessLive, (all) => (on ? all[key]?.reacts : undefined))
  const coming = useMemo(() => comingReactions(transcript, reacts), [transcript, reacts])
  const held = useRef<{ key: string; on: Map<number, BotReaction> }>({ key, on: new Map() })
  if (held.current.key !== key) held.current = { key, on: new Map() }
  return useMemo(() => {
    const { on: kept } = held.current
    for (const [index, emoji] of coming) {
      if (emoji) kept.set(index, emoji)
      else kept.delete(index)
    }
    const shown = new Map([...kept, ...landed])
    for (const [index, emoji] of coming) {
      if (emoji) shown.set(index, emoji)
      else shown.delete(index)
    }
    for (const index of landed.keys()) if (!coming.has(index)) kept.delete(index)
    return shown
  }, [landed, coming])
}
