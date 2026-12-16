import { expect, test } from "bun:test"
import { keptLooks } from "../src/bots/bots.ts"

test("a look seen before is ready on the next load, and bad stored data is ignored", () => {
  const look = { hair: "pony", color: "#e9e9ee", acc: ["scarf"] }
  expect(keptLooks(JSON.stringify({ t1: look, t2: null }))).toEqual({ t1: { images: {}, look } })
  expect(keptLooks("not json")).toEqual({})
  expect(keptLooks(null)).toEqual({})
})
