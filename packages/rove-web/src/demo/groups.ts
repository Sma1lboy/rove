import { type BotGroup, type GroupTurn, groupMembers, groupOrder } from "@sma1lboy/rove-core/bots/group.ts"

import { t } from "../i18n/index.ts"

const members = groupMembers([
  { taskId: "B-ALFRED", id: "alfred", name: "Alfred" },
  { taskId: "B-MOMO", id: "yuzu", name: "Yuzu" },
])
const first: BotGroup = { id: "brief", name: "Release planning", members, updated: 1, seq: 1 }
const groups = new Map([[first.id, first]])
const history = new Map<string, GroupTurn[]>([
  [
    first.id,
    [
      {
        seq: 1,
        ended: "quiet",
        text: "@Alfred what’s still open? @Yuzu turn that into a launch checklist.",
        replies: members.map((member) => ({
          member,
          state: "done",
          text:
            member.id === "alfred"
              ? "The refund webhook test is still flaky. The invoice labels are already merged."
              : "1. Fix the webhook test and rerun the payments suite.\n2. Check the invoice labels on staging.\n3. Tag the release once both checks pass.",
        })),
      },
    ],
  ],
])

export function demoGroups(op: string, args: Record<string, unknown>) {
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
      const [lead, ...rest] = groupOrder(group.members, turn.text, turn.seq)
      turns[turns.length - 1] = {
        text: turn.text,
        seq: turn.seq,
        ended: "quiet",
        replies: [
          ...(lead ? [{ member: lead, state: "done" as const, text: t("bots.demoReply") }] : []),
          ...rest.map((member) => ({ member, state: "silent" as const, why: "nothing-new" as const })),
        ],
      }
    }
    return { group, turn }
  }
  if (op === "bots.groupCancel" || op === "bots.groupStop" || op === "bots.groupResume") return { ok: true }
  if (op === "bots.groupHistory") return { turns: turns.slice(0, Number(args.before) - 1) }
  if (op === "bots.groupSend") {
    const text = String(args.text)
    const seq = turns.length + 1
    const lead = groupOrder(group.members, text, seq)[0]
    turns.push({ seq, text, open: true, replies: lead ? [{ member: lead, state: "pending", stage: "judge" }] : [] })
    history.set(id, turns)
    groups.set(id, { ...group, seq, updated: Date.now() })
    return { seq }
  }
  return {}
}
