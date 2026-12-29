import { reactsOnly } from "../cards/react.ts"
import { applyBoard } from "./group-board.ts"
import { onlyReacts } from "./group-public.ts"
import { changeTurn, turnAt } from "./group-store.ts"
import {
  type GroupReply,
  type GroupTook,
  type GroupTurn,
  acks,
  agrees,
  assents,
  declines,
  groupBusy,
  messageAt,
} from "./group.ts"

interface Open {
  readonly ref: string
  readonly seq: number
  readonly n: number
  readonly reply: GroupReply
}

const open = (turn: GroupTurn): Open[] =>
  turn.replies.flatMap((reply, i) => {
    const n = reply.id ?? i + 1
    return reply.offer && !reply.offer.closed ? [{ ref: `${turn.seq}.${n}`, seq: turn.seq, n, reply }] : []
  })

function at(id: string, ref: string): Open {
  const [seq, n] = ref.split(".").map(Number)
  const turn = seq && n ? turnAt(id, seq) : null
  if (turn && groupBusy(turn)) throw new Error("Group changed or busy")
  const found = turn && open(turn).find((o) => o.n === n)
  if (!found) throw new Error("Proposal not found")
  return found
}

const change = (id: string, { seq, n }: Open, to: (reply: GroupReply) => GroupReply) =>
  changeTurn(id, seq, (turn) => ({
    ...turn,
    replies: turn.replies.map((r) => (messageAt(turn, n) === r ? to(r) : r)),
  }))

export interface Taken {
  readonly added: string[]
  readonly same: string[]
  readonly left: number
}

export function takeOffer(id: string, ref: string, picks?: readonly number[]): Taken {
  const found = at(id, ref)
  const items = (found.reply.offer?.items ?? []).filter((_, i) => !picks || picks.includes(i))
  if (!items.length) throw new Error("Nothing chosen")
  const { added, same, left } = applyBoard(id, items, { kind: "bot", member: found.reply.member }, ref)
  const board = [...added, ...same]
  change(id, found, ({ offer: _, ...reply }) => ({
    ...reply,
    ...((reply.board?.length || board.length) && { board: [...(reply.board ?? []), ...board] }),
    ...(left.length && { offer: { items: left, full: true as const } }),
  }))
  return { added, same, left: left.length }
}

export function declineOffer(id: string, ref: string): void {
  const found = at(id, ref)
  change(id, found, (reply) => ({ ...reply, offer: { items: reply.offer?.items ?? [], closed: "declined" } }))
}

export function settleOffer(id: string, turn: GroupTurn, earlier: readonly GroupTurn[]): GroupTook | undefined {
  const quoted = turn.quote?.ref
  const ack = acks(turn.text)
  const yes = assents(turn.text) || (!!quoted && agrees(turn.text))
  if (!yes && !ack && !declines(turn.text)) return
  const before = quoted
    ? earlier.find((t) => t.seq === Number(quoted.split(".")[0]))
    : earlier.findLast((t) => !(t.author && onlyReacts(t.text, t.files)))
  const offers = before ? open(before).filter((o) => !quoted || o.ref === quoted) : []
  const [only] = offers
  if (!only) return
  if (ack && !yes) return { state: "unclear" }
  if (!yes) {
    for (const o of offers) declineOffer(id, o.ref)
    return { state: "declined", ...(offers.length === 1 && { ref: only.ref, member: only.reply.member }) }
  }
  const last = before?.replies.findLast((r) => r.state === "done" && r.text && (r.offer || !reactsOnly(r.text)))
  if (offers.length > 1 || (!quoted && last !== only.reply)) return { state: "unclear" }
  const taken = takeOffer(id, only.ref)
  return {
    state: "added",
    ref: only.ref,
    member: only.reply.member,
    board: [...taken.added, ...taken.same],
    ...(taken.left && { left: taken.left }),
  }
}
