import { type HeadlessAsk, askSteps } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { expect, it } from "vitest"

const options = [
  { key: "0", label: "yes" },
  { key: "1", label: "no" },
]
const cards = [
  { label: "Install", title: "How is it installed?", options },
  { label: "Docs", title: "Where do the docs live?", options },
]

it("asks several questions as steps the owner can walk between, and ends once each has an answer", async () => {
  const replies = ["step:1", "1", "0"]
  const seen: HeadlessAsk[] = []
  const keys = await askSteps(
    {
      ask: async (card) => {
        seen.push(card)
        return replies.shift() as string
      },
      keep: () => {},
    },
    "call",
    cards,
    () => false,
  )
  expect(keys).toEqual(["0", "1"])
  expect(seen.map((card) => [card.id, card.title])).toEqual([
    ["call:0", "How is it installed?"],
    ["call:1", "Where do the docs live?"],
    ["call:0", "How is it installed?"],
  ])
  expect(seen[2]?.steps).toEqual([
    { label: "Install", current: true },
    { label: "Docs", done: true },
  ])
})

it("a single question carries no steps, and a closing key ends the round early", async () => {
  const one = await askSteps(
    { ask: async (card) => (card.steps ? "steps" : "0"), keep: () => {} },
    "call",
    cards.slice(0, 1),
    () => false,
  )
  expect(one).toEqual(["0"])
  expect(await askSteps({ ask: async () => "deny", keep: () => {} }, "call", cards, (key) => key === "deny")).toEqual([
    "deny",
    undefined,
  ])
})
