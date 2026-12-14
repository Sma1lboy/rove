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
