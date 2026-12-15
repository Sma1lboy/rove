import type {
  BoardItem,
  BotGroup,
  GroupAround,
  GroupFound,
  GroupHandoff,
  GroupHit,
  GroupTurn,
} from "@sma1lboy/rove-core/bots/group.ts"
import { foldText, searchTerms } from "@sma1lboy/rove-core/bots/group.ts"

type Member = BotGroup["members"][number]

const SAID: Record<number, string> = {
  3: "First plan: freeze on March 7, ship on March 12.",
  10: "The retry must be idempotent, or a refund is paid twice.",
  20: "QA-77 is the flaky checkout case.",
  30: "Still idempotent after the queue change.",
  50: "Idempotent on staging as well.",
}

export function archiveDemo(members: readonly Member[], turns = 60) {
  const now = Date.now()
  const history: GroupTurn[] = Array.from({ length: turns }, (_, i) => {
    const seq = i + 1
    const at = now - (turns - i) * 3_600_000
    const member = members[seq % members.length] as Member
    return {
      seq,
      at,
      ended: "quiet",
      text: `@${member.name} how is step ${seq} going?`,
      replies: [{ id: 1, member, state: "done", at: at + 60_000, text: SAID[seq] ?? `Step ${seq} is on track.` }],
    }
  })
  const group: BotGroup = { id: "archive", name: "Launch archive", members: [...members], updated: 1, seq: turns }
  const board: BoardItem[] = [
    { id: "a-1", kind: "decision", text: "Ship on March 12", by: { kind: "owner" }, at: now, from: "3.1" },
  ]
  const sent: GroupHandoff[] = SHOPS.map((repo, i) => ({
    id: `h-${i + 1}`,
    item: "a-1",
    to: { kind: "issue", repo, issue: 1, title: "Ship on March 12" },
    at: now - 3 * 86_400_000,
  }))
  return { group, history, board, sent }
}

const SHOPS = ["/demo/client/shop", "/demo/agency/shop"]

export function demoKanban(op: string, args: Record<string, unknown>) {
  if (op === "builtinMods.list") return { mods: [{ id: "kanban", installed: true }] }
  if (op !== "issue.list") return { repos: SHOPS }
  const status = args.repo === SHOPS[1] ? "doing" : "open"
  return {
    repoRoot: String(args.repo),
    nextId: 2,
    issues: [{ id: 1, title: "Ship on March 12", status, created: "2026-12-01", body: "" }],
  }
}

const said = (turn: GroupTurn) => [
  { ref: String(turn.seq), text: turn.text, at: turn.at },
  ...turn.replies.flatMap((r, i) =>
    r.state === "done" && r.text
      ? [{ ref: `${turn.seq}.${r.id ?? i + 1}`, text: r.text, at: r.at, member: r.member }]
      : [],
  ),
]

export function demoFind(
  op: string,
  args: Record<string, unknown>,
  turns: readonly GroupTurn[],
): GroupFound | GroupAround {
  if (op === "bots.groupSearch") {
    const terms = searchTerms(String(args.q ?? ""))
    const hits: GroupHit[] = [...turns]
      .reverse()
      .flatMap(said)
      .filter((m) => terms.length > 0 && terms.every((term) => foldText(m.text).includes(term)))
      .map((m) => ({ ...m, seq: Number.parseInt(m.ref, 10), count: 1 }))
    return { hits, reached: 1 }
  }
  const at = args.ref ? turns.findIndex((turn) => said(turn).some((m) => m.ref === args.ref)) : -1
  if (args.ref && at < 0) throw new Error("NOT_FOUND")
  const from = args.ref
    ? at - 6
    : args.before
      ? turns.findIndex((x) => x.seq === args.before) - 12
      : turns.findIndex((x) => x.seq === args.after) + 1
  const to = args.ref ? at + 7 : args.before ? from + 12 : from + 12
  const lo = Math.max(0, from)
  const hi = Math.min(turns.length, to)
  return { turns: turns.slice(lo, hi), older: lo > 0, newer: hi < turns.length }
}
