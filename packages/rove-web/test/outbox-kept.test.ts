import { expect, test } from "bun:test"
import { keptOutbox } from "../src/transcript/outbox.tsx"

test("messages still waiting when the page reloads come back, and a damaged record is dropped", () => {
  const items = { "t::tab-1": [{ id: 4, text: "later", waits: true }] }
  expect(keptOutbox(JSON.stringify({ items, since: [[4, 12]] }))).toEqual({ items, since: [[4, 12]] })
  expect(keptOutbox("{oops")).toEqual({ items: {}, since: [] })
  expect(keptOutbox(null)).toEqual({ items: {}, since: [] })
})
