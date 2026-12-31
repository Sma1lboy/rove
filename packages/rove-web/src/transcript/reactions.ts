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

export function newestAsk(
  transcript: Transcript | undefined,
): { readonly index: number; readonly open: boolean; readonly at: number } | undefined {
  const entries = transcript?.entries ?? []
  const entry = entries.filter((one) => asks(one) !== undefined).at(-1)
  return entry && asks(entry) === "owner"
    ? { index: entry.index, open: entry === entries.at(-1), at: Date.parse(entry.at) }
    : undefined
}

export const comingReaction = (reacts: HeadlessLive["reacts"], since: number): BotReaction | undefined =>
  reacts?.filter((react) => !react.quote && react.at !== undefined && react.at >= since).at(-1)?.emoji

const READ = new WeakMap<Entry, Entry>()
const CHATS = new WeakMap<Transcript, Transcript>()

function readEntry(entry: Entry): Entry {
  if (entry.role !== "assistant" || !entry.text.trimStart().startsWith("[react")) return entry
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
      reacts: entry.reacts,
    })),
  )
}

const NONE: ReadonlyMap<number, BotReaction> = new Map()

export function useReactions(
  on: boolean,
  taskId: string,
  tabId: string,
  transcript: Transcript | undefined,
): ReadonlyMap<number, BotReaction> {
  const landed = useMemo(() => (on ? ownerReactions(transcript) : NONE), [on, transcript])
  const newest = useMemo(() => (on ? newestAsk(transcript) : undefined), [on, transcript])
  const coming = useSelector(headlessLive, (all) =>
    on && newest ? comingReaction(all[liveKey(taskId, tabId)]?.reacts, newest.at) : undefined,
  )
  const held = useRef<{ taskId: string; index: number; emoji: BotReaction } | null>(null)
  const was = held.current
  if (was && (was.taskId !== taskId || landed.has(was.index) || newest?.index !== was.index)) held.current = null
  if (coming && newest?.open && !landed.has(newest.index)) held.current = { taskId, index: newest.index, emoji: coming }
  const index = held.current?.index
  const emoji = held.current?.emoji
  return useMemo(
    () => (index === undefined || !emoji ? landed : new Map([...landed, [index, emoji]])),
    [landed, index, emoji],
  )
}
