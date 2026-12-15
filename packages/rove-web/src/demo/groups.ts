import type { BoardItem } from "@sma1lboy/rove-core/bots/group.ts"
import { type BotGroup, type GroupTurn, groupMembers, groupOrder } from "@sma1lboy/rove-core/bots/group.ts"

import { t } from "../i18n/index.ts"

const members = groupMembers([
  { taskId: "B-ALFRED", id: "alfred", name: "Alfred" },
  { taskId: "B-MOMO", id: "yuzu", name: "Yuzu" },
])
const first: BotGroup = {
  id: "brief",
  name: "Release planning",
  members,
  updated: 1,
  seq: 2,
  last: "On it.",
  lastBy: "Yuzu",
}
const groups = new Map([[first.id, first]])
const history = new Map<string, GroupTurn[]>([
  [
    first.id,
    [
      {
        seq: 1,
        at: Date.now() - 40 * 60_000,
        ended: "quiet",
        text: "@Alfred what’s still open? @Yuzu turn that into a launch checklist.",
        replies: members.map((member, i) => ({
          member,
          state: "done",
          at: Date.now() - (39 - i) * 60_000,
          text:
            member.id === "alfred"
              ? "The refund webhook test is still flaky. The invoice labels are already merged."
              : "1. Fix the webhook test and rerun the payments suite.\n2. Check the invoice labels on staging.\n3. Tag the release once both checks pass.",
        })),
      },
      {
        seq: 2,
        at: Date.now() - 30 * 60_000,
        ended: "quiet",
        text: "Thanks, both.",
        replies: members.map((member, i) => ({
          member,
          state: "done",
          at: Date.now() - (29 - i) * 60_000,
          text: member.id === "alfred" ? "Any time." : "On it.",
        })),
      },
    ],
  ],
])

const boards = new Map<string, BoardItem[]>([
  [
    first.id,
    [
      {
        id: "b-1",
        kind: "todo",
        text: "Fix the webhook test and rerun the payments suite",
        by: { kind: "bot", member: members[1] as (typeof members)[number] },
        at: Date.now() - 38 * 60_000,
      },
    ],
  ],
])

function demoBoard(op: string, args: Record<string, unknown>, id: string) {
  const items = boards.get(id) ?? []
  boards.set(id, items)
  if (op === "bots.boardAdd") {
    const item: BoardItem = {
      id: `b-${items.length + 1}`,
      kind: args.kind as BoardItem["kind"],
      text: String(args.text),
      ...(typeof args.url === "string" && { url: args.url }),
      ...(typeof args.from === "string" && { from: args.from }),
      by: { kind: "owner" },
      at: Date.now(),
    }
    items.push(item)
    return { id: item.id }
  }
  const at = items.findIndex((item) => item.id === args.item)
  if (op === "bots.boardDone" && at >= 0) {
    const item = items[at] as BoardItem
    const { done: _, ...rest } = item
    items[at] = args.done ? { ...rest, done: { by: { kind: "owner" }, at: Date.now() } } : rest
  }
  if (op === "bots.boardRemove" && at >= 0) items.splice(at, 1)
  return op === "bots.boardRead" ? { next: items.length + 1, items } : { ok: true }
}

let ownerLook: unknown = null

export function demoGroups(op: string, args: Record<string, unknown>) {
  if (op === "bots.ownerLook") return ownerLook ? { look: ownerLook } : {}
  if (op === "bots.ownerLookSet") {
    ownerLook = args.look
    return {}
  }
  if (op === "bots.groups") return { groups: [...groups.values()] }
  const id = String(args.id ?? crypto.randomUUID())
  const group = groups.get(id)
  const turns = history.get(id) ?? []
  if (op === "bots.groupSave") {
    const chosen = groupMembers(
      (args.members as { id: string; taskId: string }[]).map(
        (bot) => members.find((m) => m.taskId === bot.taskId) ?? { ...bot, name: bot.id },
      ),
    )
    const next = { id, name: String(args.name), members: chosen, updated: Date.now(), seq: turns.length }
    groups.set(id, next)
    return next
  }
  if (!group) throw new Error("Unknown group")
  if (op === "bots.groupDelete") {
    groups.delete(id)
    return { ok: true }
  }
  if (op === "bots.groupRead") {
    const turn = turns.at(-1) ?? null
    if (turn?.open) {
      const [lead, ...rest] = groupOrder(group.members, turn, turn.seq)
      turns[turns.length - 1] = {
        text: turn.text,
        seq: turn.seq,
        ...(turn.at && { at: turn.at }),
        ended: "quiet",
        replies: [
          ...(lead ? [{ member: lead, state: "done" as const, at: Date.now(), text: t("bots.demoReply") }] : []),
          ...rest.map((member) => ({ member, state: "silent" as const, why: "nothing-new" as const })),
        ],
      }
    }
    return { group, turn }
  }
  if (op.startsWith("bots.board")) return demoBoard(op, args, id)
  if (op === "bots.groupInfo") return { members: group.members.map((m) => ({ taskId: m.taskId, role: "" })) }
  if (op === "bots.groupThreads") return { threads: [] }
  if (op === "bots.groupCancel" || op === "bots.groupStop" || op === "bots.groupResume") return { ok: true }
  if (op === "bots.groupHistory") return { turns: turns.slice(0, Number(args.before) - 1) }
  if (op === "bots.groupSend") {
    const text = String(args.text)
    const seq = turns.length + 1
    const lead = groupOrder(group.members, { text }, seq)[0]
    turns.push({
      seq,
      at: Date.now(),
      text,
      open: true,
      replies: lead ? [{ member: lead, state: "pending", stage: "judge" }] : [],
    })
    history.set(id, turns)
    groups.set(id, { ...group, seq, updated: Date.now() })
    return { seq }
  }
  return {}
}
