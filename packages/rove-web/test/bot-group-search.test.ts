import { expect, test } from "bun:test"
import { marked } from "../src/bots/bot-group-search.tsx"

test("a search result marks each word that was searched, whatever its case, and leaves the rest as written", () => {
  expect(marked("Ship QA-77 before qa-77b", "qa-77")).toEqual([
    "Ship ",
    { hit: "QA-77" },
    " before ",
    { hit: "qa-77" },
    "b",
  ])
  expect(marked("回滚预案在周四", "回滚 周四")).toEqual([{ hit: "回滚" }, "预案在", { hit: "周四" }])
  expect(marked("nothing here", "absent")).toEqual(["nothing here"])
})
