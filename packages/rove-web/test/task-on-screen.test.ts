import { expect, test } from "bun:test"
import { taskOnScreen } from "../src/shell/layout.ts"

test("a task behind New session or a page is not viewed, so its unread mark stays, on a wide screen too", () => {
  expect(taskOnScreen(null, false)).toBe(true)
  expect(taskOnScreen(null, true)).toBe(false)
  expect(taskOnScreen("content", false)).toBe(true)
  expect(taskOnScreen("content", true)).toBe(false)
  expect(taskOnScreen("sidebar", false)).toBe(false)
})
