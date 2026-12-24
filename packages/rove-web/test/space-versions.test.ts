import { expect, test } from "bun:test"
import { restoreOf, waysBack } from "../src/spaces/space-versions.tsx"

const kept = { version: 4, at: 1, good: true, rev: 9 }
const pageOnly = { version: 2, at: 1, good: true }

test("a version whose data is gone never asks for the data back", () => {
  expect(waysBack(pageOnly, false)).toEqual(["page"])
  expect(restoreOf("m/s", pageOnly, "both")).toEqual({ space: "m/s", version: 2, data: false })
  expect(waysBack(kept, false)).toEqual(["page", "both"])
  expect(restoreOf("m/s", kept, "page").data).toBe(false)
  expect(restoreOf("m/s", kept, "both").data).toBe(true)
})

test("the newest version only offers its data, and nothing when that is gone", () => {
  expect(waysBack(kept, true)).toEqual(["both"])
  expect(waysBack(pageOnly, true)).toEqual([])
})
