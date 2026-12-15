import { expect, test } from "bun:test"
import { type BotGroup, GROUP_LIMIT, groupMembers } from "@sma1lboy/rove-core/bots/group.ts"
import { groupChoices } from "../src/bot-groups.ts"

const bots = ["alfred", "yuzu", "scout", "pip", "ivy", "kit", "moss"].map((id) => ({
  id,
  taskId: `T-${id}`,
  name: id,
}))
const group = (id: string, n: number): BotGroup => ({
  id,
  name: id,
  members: groupMembers(bots.slice(0, n)),
  seq: 0,
  updated: 1,
})

test("a bot's invite menu lists the groups it is in apart from the ones it can still join", () => {
  const groups = [group("pair", 2), group("full", GROUP_LIMIT), group("trio", 3)]
  expect(groupChoices(groups, "T-yuzu")).toEqual({ joined: groups, open: [] })
  const choices = groupChoices(groups, "T-scout")
  expect(choices.joined.map((g) => g.id)).toEqual(["full", "trio"])
  expect(choices.open.map((g) => g.id)).toEqual(["pair"])
  expect(groupChoices(groups, "T-moss").open.map((g) => g.id)).toEqual(["pair", "trio"])
})

const pair = groupMembers(bots.slice(0, 2))
const [alfred, yuzu] = pair as [(typeof pair)[number], (typeof pair)[number]]

test("the stream shows who said each message, joins runs by one author and never invents a time", async () => {
  const { joinsPrevious, turnMessages } = await import("../src/bot-group-messages.ts")
  const at = Date.UTC(2026, 11, 14, 9)
  const msgs = turnMessages({
    seq: 3,
    at,
    text: "大家好？",
    replies: [
      { id: 1, member: alfred, state: "done", text: "早！", at: at + 1000 },
      { id: 2, member: yuzu, state: "silent", why: "nothing-new" },
      { id: 3, member: alfred, state: "done", text: "需要我看什么吗？", at: at + 2000 },
      { id: 4, member: yuzu, state: "pending", stage: "reply" },
      { id: 5, member: yuzu, state: "failed" },
    ],
  })
  expect(msgs.map((m) => [m.ref, m.who?.id ?? "you", m.state])).toEqual([
    ["3", "you", "said"],
    ["3.1", "alfred", "done"],
    ["3.3", "alfred", "done"],
    ["3.5", "yuzu", "failed"],
  ])
  expect(msgs.map((m, i) => joinsPrevious(msgs[i - 1], m))).toEqual([false, false, true, false])
  const old = turnMessages({ seq: 1, text: "hi", replies: [{ member: alfred, state: "done", text: "hey" }] })
  expect(old.map((m) => m.at)).toEqual([undefined, undefined])
  expect(joinsPrevious(msgs[2], { ...(old[1] as (typeof old)[number]) })).toBe(false)
  const quoted = { ...(msgs[2] as (typeof msgs)[number]), quote: { ref: "3", excerpt: "大家好？" } }
  expect(joinsPrevious(msgs[1], quoted)).toBe(false)
})

test("the working strip lists only bots with a live row, and nothing once the turn ends", async () => {
  const { working } = await import("../src/bot-group-messages.ts")
  const base = { seq: 4, text: "q", open: true as const }
  expect(
    working({
      ...base,
      replies: [
        { member: alfred, state: "pending", stage: "judge" },
        { member: yuzu, state: "pending", stage: "reply" },
      ],
    }).map((w) => [w.member.id, w.act]),
  ).toEqual([
    ["yuzu", "replying"],
    ["alfred", "reading"],
  ])
  expect(working({ seq: 4, text: "q", ended: "stopped", replies: [{ member: alfred, state: "stopped" }] })).toEqual([])
  expect(working(null)).toEqual([])
})

test("a bot nobody called that fails to judge stays out of the stream and shows an engine error in Members", async () => {
  const { engineErrors, turnMessages } = await import("../src/bot-group-messages.ts")
  const turn = {
    seq: 7,
    text: "@alfred hi",
    replies: [
      { id: 1, member: alfred, state: "failed" as const, stage: "reply" as const },
      { id: 2, member: yuzu, state: "failed" as const, stage: "judge" as const },
    ],
  }
  expect(turnMessages(turn).map((m) => [m.ref, m.who?.id ?? "you", m.state])).toEqual([
    ["7", "you", "said"],
    ["7.1", "alfred", "failed"],
  ])
  expect([...engineErrors(turn)]).toEqual(["T-yuzu"])
  const later = { ...turn, replies: [...turn.replies, { id: 3, member: yuzu, state: "silent" as const }] }
  expect([...engineErrors(later)]).toEqual([])
  expect([...engineErrors(null)]).toEqual([])
})
