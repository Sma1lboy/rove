import { expect, test } from "bun:test"
import { colorIdsMissing } from "../src/sessions/task-colors.ts"

test("a long task list still asks for a number of colors the bridge accepts, the open session first", () => {
  const live = Array.from({ length: 700 }, (_, i) => ({ id: `T${i}` }))
  const ids = colorIdsMissing(live, "ARCHIVED", { T0: "#fff" })
  expect(ids).toHaveLength(500)
  expect(ids[0]).toBe("ARCHIVED")
  expect(ids).not.toContain("T0")
})
