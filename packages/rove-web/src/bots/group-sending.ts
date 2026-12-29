import type { GroupQueued, GroupQuote, GroupTurn } from "@sma1lboy/rove-core/bots/group.ts"
import { createStore } from "../store.ts"
import type { GroupMsg } from "./bot-group-messages.ts"

export interface GroupSending {
  readonly key: string
  readonly id: string
  readonly thread?: string
  readonly text: string
  readonly at: number
  readonly after: number
  readonly quote?: GroupQuote
  readonly toQueue: boolean
  readonly seq?: number
  readonly queued?: string
}

export const groupSending = createStore<readonly GroupSending[]>([])

export const addSending = (one: GroupSending): void => groupSending.set([...groupSending.get(), one])
export const dropSending = (key: string): void => groupSending.set(groupSending.get().filter((one) => one.key !== key))
export const patchSending = (key: string, part: Partial<GroupSending>): void =>
  groupSending.set(groupSending.get().map((one) => (one.key === key ? { ...one, ...part } : one)))

export function arrived(one: GroupSending, turn: GroupTurn | null, queue: readonly GroupQueued[]): boolean {
  if (one.queued !== undefined) return queue.some((q) => q.id === one.queued)
  if (one.seq !== undefined) return !!turn && turn.seq >= one.seq
  if (turn && !turn.author && turn.seq > one.after && turn.text === one.text) return true
  return queue.some((q) => q.text === one.text && !q.state)
}

export const sendingMsgs = (list: readonly GroupSending[], id: string, thread: string | undefined): GroupMsg[] =>
  list
    .filter((one) => one.id === id && one.thread === thread && !one.toQueue)
    .map((one) => ({
      ref: one.seq === undefined ? `sending:${one.key}` : `${one.seq}`,
      seq: one.seq ?? Number.MAX_SAFE_INTEGER,
      who: null,
      state: "said" as const,
      text: one.text,
      at: one.at,
      ...(one.quote && { quote: one.quote }),
      sending: true as const,
    }))

export const sendingRows = (
  list: readonly GroupSending[],
  id: string,
  thread: string | undefined,
): (GroupQueued & { readonly pending: true })[] =>
  list
    .filter((one) => one.id === id && one.thread === thread && one.toQueue)
    .map((one) => ({ id: `sending:${one.key}`, text: one.text, members: [], pending: true as const }))
