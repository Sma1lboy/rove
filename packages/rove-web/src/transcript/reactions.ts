import type { BotReaction } from "@sma1lboy/rove-core/cards/react.ts"
import { useMemo, useRef } from "react"
import { useSelector } from "../store.ts"
import { headlessLive, liveKey } from "./headless-live.ts"
import { type Transcript, newestAsk, ownerReactions } from "./transcript-data.ts"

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
    on ? all[liveKey(taskId, tabId)]?.reacts?.filter((react) => !react.quote).at(-1)?.emoji : undefined,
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
