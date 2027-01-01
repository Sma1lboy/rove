import { expect, test } from "bun:test"
import { askLabel } from "../src/ui/chat/ask-label.ts"

test("an option that says it is recommended loses those words and is marked instead", () => {
  expect(askLabel("Squash and merge (Recommended)")).toEqual({ text: "Squash and merge", best: true })
  expect(askLabel("合并后删除分支（推荐）")).toEqual({ text: "合并后删除分支", best: true })
  expect(askLabel("(Recommended) Squash and merge")).toEqual({ text: "Squash and merge", best: true })
  expect(askLabel("【推薦】合併")).toEqual({ text: "合併", best: true })
  expect(askLabel("(Recommended by nobody) Rebase")).toEqual({ text: "(Recommended by nobody) Rebase", best: false })
})

test("an option keeps its words when they are all it has, and its mark when the asker set one", () => {
  expect(askLabel("(Recommended)")).toEqual({ text: "(Recommended)", best: false })
  expect(askLabel("Rebase")).toEqual({ text: "Rebase", best: false })
  expect(askLabel("Rebase", true)).toEqual({ text: "Rebase", best: true })
})
