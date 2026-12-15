import {
  type GroupMember,
  type GroupQuote,
  type GroupReply,
  type GroupTurn,
  groupBusy,
  groupOwed,
} from "@sma1lboy/rove-core/bots/group.ts"
import { useCallback, useEffect, useRef, useState } from "react"
import type { AppModel } from "./model.ts"

export interface GroupMsg {
  readonly ref: string
  readonly seq: number
  readonly who: GroupMember | null
  readonly state: "said" | GroupReply["state"]
  readonly text: string
  readonly at?: number
  readonly quote?: GroupQuote
  readonly files?: GroupTurn["files"]
  readonly board?: readonly string[]
}

export type Act = "reading" | "next" | "replying"
const ACT: Record<NonNullable<GroupReply["stage"]>, Act> = { judge: "reading", queued: "next", reply: "replying" }

export function working(turn: GroupTurn | null): { member: GroupMember; act: Act }[] {
  if (!turn || !groupBusy(turn)) return []
  const seen = new Set<string>()
  const order = { replying: 0, next: 1, reading: 2 }
  return turn.replies
    .flatMap((r) => (r.state === "pending" ? [{ member: r.member, act: ACT[r.stage ?? "reply"] }] : []))
    .filter((w) => !seen.has(w.member.taskId) && !!seen.add(w.member.taskId))
    .sort((a, b) => order[a.act] - order[b.act])
}

const SHOWN = new Set<GroupReply["state"]>(["done", "failed", "unavailable", "interrupted", "stopped"])
// A bot nobody called that fails stays out of the stream; Members shows it as an engine error.
function uncalledFailures(turn: GroupTurn): (r: GroupReply) => boolean {
  if (!turn.replies.some((r) => r.state === "failed")) return () => false
  const members = [...new Map(turn.replies.map((r) => [r.member.taskId, r.member])).values()]
  const owed = new Set(groupOwed(members, turn).map((m) => m.taskId))
  return (r) => r.state === "failed" && !owed.has(r.member.taskId)
}

export function engineErrors(turn: GroupTurn | null): Set<string> {
  if (!turn) return new Set()
  const hidden = uncalledFailures(turn)
  const last = new Map(turn.replies.map((r) => [r.member.taskId, r]))
  return new Set([...last].flatMap(([taskId, r]) => (hidden(r) ? [taskId] : [])))
}

export function turnMessages(turn: GroupTurn): GroupMsg[] {
  const owner: GroupMsg = {
    ref: `${turn.seq}`,
    seq: turn.seq,
    who: null,
    state: "said",
    text: turn.text,
    ...(turn.at && { at: turn.at }),
    ...(turn.quote && { quote: turn.quote }),
    ...(turn.files && { files: turn.files }),
  }
  const hidden = uncalledFailures(turn)
  const rows = turn.replies.flatMap((row, i) =>
    SHOWN.has(row.state) && !hidden(row)
      ? [
          {
            ref: `${turn.seq}.${row.id ?? i + 1}`,
            seq: turn.seq,
            who: row.member,
            state: row.state,
            text: row.text ?? "",
            ...(row.at && { at: row.at }),
            ...(row.board && { board: row.board }),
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

export const clock = (at: number, locale: string) =>
  new Date(at).toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" })

export function useGroupTurns(model: AppModel, id: string, latest: GroupTurn | null) {
  const [turns, setTurns] = useState<ReadonlyMap<number, GroupTurn>>(new Map())
  const [oldest, setOldest] = useState<number | null>(null)
  const loading = useRef<Promise<void> | null>(null)
  const page = useCallback(
    async (before: number) => {
      const { turns: got } = await model.client.request<{ turns: GroupTurn[] }>("bots.groupHistory", { id, before })
      setTurns((now) => {
        const next = new Map(now)
        for (const turn of got)
          if (!next.has(turn.seq) || groupBusy(next.get(turn.seq) ?? null)) next.set(turn.seq, turn)
        return next
      })
      setOldest((now) => Math.min(now ?? before, got[0]?.seq ?? 1))
    },
    [model, id],
  )
  useEffect(() => {
    if (!latest) return
    setTurns((now) => {
      const next = new Map(now)
      next.set(latest.seq, latest)
      return next
    })
    setOldest((now) => now ?? latest.seq)
  }, [latest])
  const gap =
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
  const list = [...turns.values()].sort((a, b) => a.seq - b.seq)
  return { turns: list, older, more: !!oldest && oldest > 1, oldest }
}
