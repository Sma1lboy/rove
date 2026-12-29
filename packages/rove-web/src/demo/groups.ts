import type { BoardItem, GroupHandoff, GroupQueued } from "@sma1lboy/rove-core/bots/group.ts"
import { type BotGroup, type GroupTurn, groupMembers, groupOrder } from "@sma1lboy/rove-core/bots/group.ts"

import { t } from "../i18n/index.ts"
import { archiveDemo, demoFind } from "./group-archive.ts"

const rich = new URLSearchParams(globalThis.location?.search).has("rich")
const reacts = new URLSearchParams(globalThis.location?.search).has("react")
const RICH =
  "Any time. The clock fix:\n\n```ts\nconst now = Date.now()\nawait handleRefundWebhook(event, { now })\n```\n\nCI run: https://ci.example.com/runs/42"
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
          text: reacts
            ? member.id === "alfred"
              ? "[react ❤️]"
              : "[react 👍]\nOn it."
            : member.id === "alfred"
              ? rich
                ? RICH
                : "Any time."
              : "On it.",
        })),
      },
      {
        seq: 3,
        at: Date.now() - 20 * 60_000,
        ended: "quiet",
        text: "@Yuzu mock a few tasks for launch day.",
        replies: [
          {
            id: 1,
            member: members[1] as (typeof members)[number],
            state: "done",
            at: Date.now() - 19 * 60_000,
            text: "Three to start with. They are ready to add.",
            offer: {
              items: [
                { kind: "todo", text: "Mock the refund webhook" },
                { kind: "todo", text: "Mock the invoice list" },
                { kind: "decision", text: "Fixtures live in /mocks" },
              ],
            },
          },
        ],
      },
    ],
  ],
])

const sent = new Map<string, GroupHandoff[]>()
const waiting: GroupQueued[] = new URLSearchParams(globalThis.location?.search).has("outbox")
  ? [
      { id: "q-main", members: [], text: "Ask QA about the flaky case" },
      { id: "q-thread", members: [], text: "Move the freeze to the 8th?", thread: "60.1" },
      ...(globalThis.location?.search.includes("outbox=race")
        ? [{ id: "q-main-2", members: [], text: "Who owns the rollback?" }]
        : []),
    ]
  : []
const queuedGroups = new Set<string>()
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

if (new URLSearchParams(globalThis.location?.search).has("archive")) {
  const archive = archiveDemo(members)
  groups.set(archive.group.id, archive.group)
  history.set(archive.group.id, archive.history)
  boards.set(archive.group.id, archive.board)
  sent.set(archive.group.id, archive.sent)
}
const asides = new Map<number, GroupTurn>()
const typingDemo = new URLSearchParams(globalThis.location?.search).has("typing")
const live = new Map<string, GroupTurn>()

function demoFollow(op: string, args: Record<string, unknown>, id: string) {
  const items = boards.get(id) ?? []
  const [seq, n] = String(args.ref ?? args.from ?? "")
    .split(".")
    .map(Number)
  const turns = history.get(id) ?? []
  const at = turns.findIndex((turn) => turn.seq === seq)
  const turn = turns[at] ?? asides.get(seq ?? 0)
  if (op === "bots.handOff") {
    const list = sent.get(id) ?? []
    sent.set(id, list)
    const where = String(args.repo ?? args.task)
    if (args.dry) {
      const said = n ? turn?.replies.find((r, i) => (r.id ?? i + 1) === n)?.text : turn?.text
      const kept = items.find((item) => item.id === args.item)?.text
      return { text: `${kept ?? said ?? ""}\n\nFrom the group chat "Release planning".` }
    }
    const key = typeof args.item === "string" ? { item: args.item } : { from: String(args.from) }
    const same = list.find((h) => h.item === key.item && (key.item || h.from === key.from) && place(h) === where)
    if (same) return { handoff: same, same: true }
    const to: GroupHandoff["to"] =
      args.to === "issue"
        ? { kind: "issue", repo: where, issue: list.length + 7, title: String(args.title) }
        : { kind: "session", task: where, name: "Yuzu" }
    const handoff = { id: `h-${list.length + 1}`, ...key, to, at: Date.now() }
    list.push(handoff)
    return { handoff }
  }
  if (!turn) return {}
  const took: string[] = []
  const replies = turn.replies.map((reply) => {
    if (reply.id !== n || !reply.offer) return reply
    if (op === "bots.offerDecline") return { ...reply, offer: { ...reply.offer, closed: "declined" as const } }
    const picks = Array.isArray(args.picks) ? (args.picks as number[]) : reply.offer.items.map((_, i) => i)
    const added = picks.map((i) => {
      const item = { id: `b-${items.length + 1}`, ...reply.offer?.items[i], from: String(args.ref) } as BoardItem
      items.push({ ...item, by: { kind: "bot", member: reply.member }, at: Date.now() })
      return item.id
    })
    took.push(...added)
    const { offer: _, ...rest } = reply
    return { ...rest, board: added }
  })
  turns[at] = { ...turn, replies }
  boards.set(id, items)
  return { added: took, same: [], left: 0 }
}

const place = ({ to }: GroupHandoff) => (to.kind === "issue" ? to.repo : to.task)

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
  return op === "bots.boardRead" ? { next: items.length + 1, items, sent: sent.get(id) ?? [] } : { ok: true }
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
    if (typingDemo) {
      let liveTurn = live.get(id)
      if (!liveTurn) {
        liveTurn = {
          seq: (turn?.seq ?? 0) + 1,
          at: Date.now(),
          text: "Can you both check the launch checklist?",
          open: true,
          replies: group.members.map((member) => ({ member, state: "pending" as const, stage: "reply" as const })),
        }
        live.set(id, liveTurn)
      }
      return {
        group,
        turn: liveTurn,
        ...(waiting.length && (id === "archive" || queuedGroups.has(id)) && { queue: waiting }),
      }
    }
    return { group, turn, ...(waiting.length && (id === "archive" || queuedGroups.has(id)) && { queue: waiting }) }
  }
  if (op.startsWith("bots.board")) return demoBoard(op, args, id)
  if (op.startsWith("bots.offer") || op === "bots.handOff") return demoFollow(op, args, id)
  if (op === "bots.groupInfo") return { members: group.members.map((m) => ({ taskId: m.taskId, role: "" })) }
  if (op === "bots.groupThreads") return { threads: [] }
  if (op === "bots.groupThreadRead") {
    const root = String(args.root)
    const lead = group.members[0]
    const asked = turns.find((turn) => turn.seq === Number(root.split(".")[0]))?.text ?? ""
    const turn: GroupTurn = {
      seq: 90,
      at: Date.now(),
      ended: "quiet",
      thread: root,
      text: "Which of these goes first?",
      replies: lead
        ? [{ id: 1, member: lead, state: "done", at: Date.now(), text: "The webhook test. The rest wait on it." }]
        : [],
    }
    asides.set(turn.seq, turn)
    return { root, quote: { ref: root, excerpt: asked }, turns: args.before ? [] : [turn] }
  }
  if (op === "bots.groupCancel") {
    const at = waiting.findIndex((q) => q.id === args.queued)
    if (at < 0) throw new Error("Already sent")
    waiting.splice(at, 1)
  }
  if (op === "bots.groupStop") {
    const liveTurn = live.get(id)
    const who = typeof args.member === "string" ? args.member : null
    if (liveTurn && liveTurn.seq === Number(args.seq)) {
      live.set(id, {
        ...liveTurn,
        replies: liveTurn.replies.map((reply) =>
          (!who || reply.member.taskId === who) && reply.state === "pending"
            ? { ...reply, state: "stopped" as const }
            : reply,
        ),
      })
    }
    return { ok: true }
  }
  if (op === "bots.groupCancel" || op === "bots.groupResume") return { ok: true }
  if (op === "bots.groupHistory") return { turns: turns.filter((turn) => turn.seq < Number(args.before)).slice(-8) }
  if (op === "bots.groupSearch" || op === "bots.groupAround") return demoFind(op, args, turns)
  if (op === "bots.groupSend") {
    const text = String(args.text)
    const last = live.get(id) ?? turns.at(-1) ?? null
    if (last?.replies.some((reply) => reply.state === "pending")) {
      const queued = `q-${waiting.length + 1}`
      waiting.push({ id: queued, members: [], text })
      queuedGroups.add(id)
      return { queued }
    }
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
