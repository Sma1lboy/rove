import { expect, test } from "bun:test"
import { type BotGroup, GROUP_LIMIT, groupMembers } from "@sma1lboy/rove-core/bots/group.ts"
import { groupLine } from "../src/bots/bot-group-rows.tsx"
import { groupChoices } from "../src/bots/bot-groups.ts"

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
  const { joinsPrevious, turnMessages } = await import("../src/bots/bot-group-messages.ts")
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

test("only a bot whose reply has started streaming shows as typing; judging, queued and waiting rows stay idle", async () => {
  const { typing } = await import("../src/bots/bot-group-messages.ts")
  const base = { seq: 4, text: "q", open: true as const }
  const pending = "pending" as const
  const quiet = typing({
    ...base,
    replies: [
      { member: alfred, state: pending, stage: "judge" as const },
      { member: yuzu, state: pending, stage: "queued" as const },
      { member: alfred, state: pending, stage: "reply" as const },
    ],
  })
  expect(quiet).toEqual([])
  const live = typing({
    ...base,
    replies: [
      { member: alfred, state: pending, stage: "reply" as const, typing: true as const },
      { member: yuzu, state: pending, stage: "judge" as const },
    ],
  })
  expect(live.map((m) => m.id)).toEqual(["alfred"])
  expect(typing({ seq: 4, text: "q", ended: "stopped", replies: [{ member: alfred, state: "stopped" }] })).toEqual([])
  expect(typing({ seq: 4, text: "q", replies: [{ member: alfred, state: "interrupted", typing: true }] })).toEqual([])
  expect(typing(null)).toEqual([])
})

test("only a called bot's failure shows in the stream; an uncalled one shows an engine error in Members", async () => {
  const { engineErrors, turnMessages } = await import("../src/bots/bot-group-messages.ts")
  const failed = "failed" as const
  const shown = (t: Parameters<typeof turnMessages>[0]) => turnMessages(t).flatMap((m) => (m.who ? [m.who.id] : []))
  const named = {
    seq: 7,
    text: "@alfred hi",
    replies: [
      { id: 1, member: alfred, state: failed },
      { id: 2, member: yuzu, state: failed, stage: "judge" as const },
    ],
  }
  expect(shown(named)).toEqual(["alfred"])
  expect([...engineErrors(named).keys()]).toEqual(["T-yuzu"])
  const joined = { seq: 8, text: "这个怎么修", replies: [{ id: 1, member: yuzu, state: failed }] }
  expect(shown(joined)).toEqual([])
  expect([...engineErrors(joined).keys()]).toEqual(["T-yuzu"])
  const all = {
    seq: 9,
    text: "@everyone ready?",
    replies: [
      { member: alfred, state: failed },
      { member: yuzu, state: failed },
    ],
  }
  expect(shown(all)).toEqual(["alfred", "yuzu"])
  expect([...engineErrors(all)]).toEqual([])
  const quoted = { ...joined, quote: { ref: "6.1", excerpt: "x", member: yuzu } }
  expect(shown(quoted)).toEqual(["yuzu"])
  const kept = {
    seq: 10,
    text: "hm",
    replies: [
      { member: alfred, state: "unavailable" as const },
      { member: yuzu, state: "stopped" as const },
    ],
  }
  expect(shown(kept)).toEqual(["alfred", "yuzu"])
  const later = { ...named, replies: [...named.replies, { id: 3, member: yuzu, state: "silent" as const }] }
  expect([...engineErrors(later)]).toEqual([])
  expect([...engineErrors(null)]).toEqual([])
})

test("a group row cleans a last line kept from before Markdown was stripped, and leaves a current one alone", () => {
  const row = (over: Partial<BotGroup>) => groupLine({ ...group("g", 2), ...over })
  expect(row({ last: "done - [PR 101](https://example.com/p", lastBy: "Ivy" })).toBe("Ivy: done PR 101")
  expect(row({ last: "keep - [x](y) a_b", lastPlain: true })).toBe("keep - [x](y) a_b")
})
