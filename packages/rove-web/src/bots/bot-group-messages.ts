import {
  type GroupFault,
  type GroupMember,
  type GroupQuote,
  type GroupReply,
  type GroupRun,
  type GroupThread,
  type GroupTurn,
  groupBusy,
  groupOwed,
} from "@sma1lboy/rove-core/bots/group.ts"
import { type BotReaction, reactsOnly, readReactions, withoutReactions } from "@sma1lboy/rove-core/cards/react.ts"
import { useCallback, useEffect, useRef, useState } from "react"
import { requestRemembered } from "../lib/remembered.ts"
import { currentComputer } from "../machines/computers.ts"
import type { AppModel } from "../model.ts"
import { lastGroup } from "../rail/phone-return.ts"
import { keepEntry, keptEntries } from "../transcript/kept.ts"

export interface GroupMsg {
  readonly ref: string
  readonly seq: number
  readonly who: GroupMember | null
  readonly state: "said" | GroupReply["state"]
  readonly text: string
  readonly at?: number
  readonly quote?: GroupQuote
  readonly files?: GroupTurn["files"]
  readonly pages?: GroupTurn["pages"]
  readonly board?: readonly string[]
  readonly offer?: GroupReply["offer"]
  readonly live?: boolean
  readonly fault?: GroupFault
  readonly ask?: GroupReply["ask"]
  readonly sending?: true
  readonly reacted?: readonly { readonly emoji: BotReaction; readonly members: readonly GroupMember[] }[]
}

export function typing(turn: GroupTurn | null, runs: readonly GroupRun[] = []): GroupMember[] {
  const seen = new Set<string>()
  const live = runs.flatMap((r) => (r.typing && seen.add(r.member.taskId) ? [r.member] : []))
  if (!turn || !groupBusy(turn)) return live
  return live.concat(
    turn.replies.flatMap((r) =>
      r.state === "pending" &&
      (r.typing || r.stage === "reply") &&
      !seen.has(r.member.taskId) &&
      seen.add(r.member.taskId)
        ? [r.member]
        : [],
    ),
  )
}

const RUN_ASK = 10_000

export function withRunAsks(turn: GroupTurn, runs: readonly GroupRun[] = []): GroupTurn {
  const asks = runs.filter((r) => r.ask && r.trigger === turn.seq)
  if (!asks.length) return turn
  const rows = asks.map(
    (r, i): GroupReply => ({ id: RUN_ASK + i, member: r.member, state: "pending", stage: "reply", ask: r.ask }),
  )
  return { ...turn, replies: [...turn.replies, ...rows] }
}

export const turnIn = (turn: GroupTurn | null, thread?: string): GroupTurn | null =>
  turn && turn.thread === thread ? turn : null

const writing = (r: GroupReply) => r.state === "pending" && !!r.typing && !!r.partial

const SHOWN = new Set<GroupReply["state"]>(["done", "failed", "unavailable", "interrupted", "stopped"])
function uncalledFailures(turn: GroupTurn): (r: GroupReply) => boolean {
  if (!turn.replies.some((r) => r.state === "failed")) return () => false
  const members = [...new Map(turn.replies.map((r) => [r.member.taskId, r.member])).values()]
  const owed = new Set(groupOwed(members, turn).map((m) => m.taskId))
  return (r) => r.state === "failed" && (r.stage === "judge" || !owed.has(r.member.taskId))
}

export function engineErrors(turn: GroupTurn | null): Map<string, GroupFault | undefined> {
  if (!turn) return new Map()
  const hidden = uncalledFailures(turn)
  const last = new Map(turn.replies.map((r) => [r.member.taskId, r]))
  return new Map([...last].flatMap(([taskId, r]) => (hidden(r) ? [[taskId, r.fault] as const] : [])))
}

export function judgeFailures(turn: GroupTurn): Map<GroupFault, GroupMember[]> {
  const out = new Map<GroupFault, GroupMember[]>()
  if (groupBusy(turn) || turn.replies.some((r) => r.state === "done" || r.state === "silent")) return out
  const seen = new Set<string>()
  for (const r of turn.replies)
    if (r.state === "failed" && r.stage === "judge" && !seen.has(r.member.taskId) && seen.add(r.member.taskId)) {
      const fault = r.fault ?? "engine"
      out.set(fault, [...(out.get(fault) ?? []), r.member])
    }
  return out
}

interface Reactor {
  readonly emoji: BotReaction
  readonly member: GroupMember
}

const emojiOf = (read: ReturnType<typeof readReactions>): BotReaction | undefined =>
  read.reacts.filter((react) => !react.quote && !react.to).at(-1)?.emoji || undefined

export function postedReactions(turns: readonly GroupTurn[]): ReadonlyMap<number, readonly Reactor[]> {
  const owners = new Set(turns.flatMap((turn) => (turn.author ? [] : [turn.seq])))
  const on = new Map<number, Reactor[]>()
  let newest: number | undefined
  for (const turn of turns) {
    if (!turn.author) newest = turn.seq
    const emoji = turn.author && emojiOf(readReactions(turn.text))
    const seq = turn.quote ? Number(turn.quote.ref) : newest
    if (turn.author && emoji && seq !== undefined && owners.has(seq))
      on.set(seq, [...(on.get(seq) ?? []), { emoji, member: turn.author }])
  }
  return on
}

function byEmoji(reactors: readonly Reactor[]): GroupMsg["reacted"] {
  const last = new Map(reactors.map((one) => [one.member.taskId, one]))
  const out = new Map<BotReaction, GroupMember[]>()
  for (const { emoji, member } of last.values()) out.set(emoji, [...(out.get(emoji) ?? []), member])
  return [...out].map(([emoji, members]) => ({ emoji, members }))
}

export function turnMessages(turn: GroupTurn, posted: readonly Reactor[] = []): GroupMsg[] {
  if (turn.author) {
    if (reactsOnly(turn.text) && !turn.files?.length) return []
    return [
      {
        ref: `${turn.seq}`,
        seq: turn.seq,
        who: turn.author,
        state: turn.status ?? "done",
        text: withoutReactions(turn.text),
        ...(turn.at && { at: turn.at }),
        ...(turn.quote && { quote: turn.quote }),
        ...(turn.fault && { fault: turn.fault }),
        ...(turn.files && { files: turn.files }),
        ...(turn.pages && { pages: turn.pages }),
      },
    ]
  }
  const reactors: Reactor[] = []
  const said = turn.replies.map((row) => {
    const read = readReactions(row.text ?? row.partial ?? "", row.text === undefined)
    const emoji = emojiOf(read)
    if (emoji) reactors.push({ emoji, member: row.member })
    const { text } = read
    const only = read.reacts.length > 0 && text.trim() === "" && !row.offer && !row.ask && !row.board
    return { text, only: only && row.state === "done" }
  })
  const reacted = byEmoji([...reactors, ...posted])
  const owner: GroupMsg = {
    ref: `${turn.seq}`,
    seq: turn.seq,
    who: null,
    state: "said",
    text: turn.text,
    ...(turn.at && { at: turn.at }),
    ...(turn.quote && { quote: turn.quote }),
    ...(turn.files && { files: turn.files }),
    ...(reacted?.length && { reacted }),
  }
  const hidden = uncalledFailures(turn)
  const rows = turn.replies.flatMap((row, i) =>
    (SHOWN.has(row.state) || writing(row) || (row.state === "pending" && !!row.ask)) && !hidden(row) && !said[i]?.only
      ? [
          {
            ref: `${turn.seq}.${row.id ?? i + 1}`,
            seq: turn.seq,
            who: row.member,
            state: row.state,
            text: said[i]?.text ?? "",
            ...((writing(row) || (row.state === "pending" && row.ask)) && { live: true }),
            ...(row.state === "pending" && row.ask && { ask: row.ask }),
            ...(row.at && { at: row.at }),
            ...(row.board && { board: row.board }),
            ...(row.offer && { offer: row.offer }),
            ...(row.pages && { pages: row.pages }),
            ...(row.fault && { fault: row.fault }),
          },
        ]
      : [],
  )
  return [owner, ...rows]
}

const author = (m: GroupMsg) => m.who?.taskId ?? "owner"

export function joinsPrevious(prev: GroupMsg | undefined, m: GroupMsg): boolean {
  if (!prev || author(prev) !== author(m) || m.quote || m.state !== prev.state) return false
  if (prev.at && m.at) return m.at - prev.at < 5 * 60_000 && sameDay(prev.at, m.at)
  return !prev.at && !m.at
}

export const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString()

export function dayLine(at: number, locale: string): string {
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86_400_000)
  const day =
    days <= 1
      ? new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(-days, "day")
      : new Date(at).toLocaleDateString(locale, { month: "short", day: "numeric", weekday: "short" })
  return `${day.charAt(0).toUpperCase()}${day.slice(1)}`
}

export interface HeldTurns {
  readonly turns: ReadonlyMap<number, GroupTurn>
  readonly oldest: number | null
}

const NONE: HeldTurns = { turns: new Map(), oldest: null }
const LATEST = Number.MAX_SAFE_INTEGER
const SEEN_KEPT = 30
const KEPT_KEY = "rove.web.group"
const KEPT_GROUPS = 6
const KEPT_TURNS = 12
const KEPT_MAX_CHARS = 200_000
const seen = new Map<string, HeldTurns>()
const warming = new Set<string>()

type KeptGroup = { id: string; at: string; thread: GroupThread; turns: GroupTurn[] }

function here(): string {
  const computer = currentComputer()
  return computer ? `${computer.server} ${computer.code}` : ""
}

export const keptGroup = (id: string): KeptGroup | null =>
  keptEntries<KeptGroup>(KEPT_KEY).find((kept) => kept.id === id && kept.at === here()) ?? null

export function keepGroup(id: string, thread: GroupThread, turns: readonly GroupTurn[]): void {
  const entry = { id, at: here(), thread, turns: turns.slice(-KEPT_TURNS) }
  const fits = JSON.stringify(entry).length <= KEPT_MAX_CHARS
  keepEntry<KeptGroup>(KEPT_KEY, KEPT_GROUPS, (kept) => kept.id === id, fits ? entry : null)
}

export function forgetGroup(id: string): void {
  seen.delete(id)
  if (lastGroup.get() === id) lastGroup.set(null)
  keepEntry<KeptGroup>(KEPT_KEY, KEPT_GROUPS, (kept) => kept.id === id, null)
}

export function holdTurns(id: string, held: HeldTurns): void {
  if (!held.turns.size) return
  seen.delete(id)
  seen.set(id, held)
  if (seen.size > SEEN_KEPT) seen.delete(seen.keys().next().value as string)
}

export function heldTurns(id: string): HeldTurns {
  const cached = seen.get(id)
  if (cached) return cached
  const turns = keptGroup(id)?.turns ?? []
  return turns.length ? { turns: new Map(turns.map((turn) => [turn.seq, turn])), oldest: turns[0]?.seq ?? null } : NONE
}

export function mergePage(now: HeldTurns, got: readonly GroupTurn[], before: number, live?: number): HeldTurns {
  const first = got[0]?.seq
  if (first === undefined) return before === LATEST ? now : { ...now, oldest: 1 }
  const joins = now.turns.has(first - 1) || ![...now.turns.keys()].some((seq) => seq < first)
  const next = new Map(joins ? now.turns : [...now.turns].filter(([seq]) => seq >= first))
  for (const turn of got) if (turn.seq !== live || !next.has(turn.seq)) next.set(turn.seq, turn)
  return { turns: next, oldest: joins ? Math.min(now.oldest ?? first, first) : first }
}

const readPage = (model: AppModel, id: string, before: number) =>
  model.client.request<{ turns: GroupTurn[] }>("bots.groupHistory", { id, before }).then((reply) => reply.turns)

export function warmGroup(model: AppModel, id: string): void {
  if (seen.has(id) || warming.has(id)) return
  warming.add(id)
  void requestRemembered(model, "bots.groupRead", { id }).catch(() => {})
  readPage(model, id, LATEST)
    .then((got) => !seen.has(id) && holdTurns(id, mergePage(NONE, got, LATEST)))
    .catch(() => {})
    .finally(() => warming.delete(id))
}

export function useGroupTurns(model: AppModel, id: string, latest: GroupTurn | null) {
  const [held, setHeld] = useState<HeldTurns>(() => heldTurns(id))
  const [ready, setReady] = useState(() => held.turns.size > 0)
  const { turns, oldest } = held
  useEffect(() => {
    if (ready) holdTurns(id, held)
  }, [id, held, ready])
  const loading = useRef<Promise<void> | null>(null)
  const live = useRef<number | undefined>(undefined)
  live.current = latest?.seq
  const page = useCallback(
    async (before: number) => {
      const got = await readPage(model, id, before)
      setHeld((now) => mergePage(now, got, before, live.current))
    },
    [model, id],
  )
  useEffect(() => {
    loading.current = page(LATEST)
      .catch(() => {})
      .finally(() => {
        loading.current = null
        setReady(true)
      })
  }, [page])
  useEffect(() => {
    if (!latest) return
    setHeld((now) => ({ turns: new Map(now.turns).set(latest.seq, latest), oldest: now.oldest ?? latest.seq }))
  }, [latest])
  const took = latest?.took ? latest.seq : 0
  useEffect(() => {
    if (took) void page(took).catch(() => {})
  }, [took, page])
  const gap =
    ready &&
    !!latest &&
    latest.seq > 1 &&
    (!turns.has(latest.seq - 1) || [...turns.values()].some((t) => t.seq < latest.seq && groupBusy(t)))
  useEffect(() => {
    if (gap && latest && !loading.current)
      loading.current = page(latest.seq)
        .catch(() => {})
        .finally(() => {
          loading.current = null
        })
  }, [gap, latest, page])
  const older = useCallback((): Promise<boolean> => {
    if (loading.current) return loading.current.then(() => true)
    if (!oldest || oldest <= 1) return Promise.resolve(false)
    const run = page(oldest).then(
      () => true,
      () => false,
    )
    loading.current = run.then(() => {
      loading.current = null
    })
    return run
  }, [oldest, page])
  const list = ready ? [...turns.values()].sort((a, b) => a.seq - b.seq) : []
  return { turns: list, older, again: page, more: ready && !!oldest && oldest > 1, oldest, pending: !ready }
}
