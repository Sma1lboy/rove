import { expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import type { TaskRow } from "rove-bridge/protocol"
import { Changed } from "../src/review/pr-strip.tsx"

const task = (changes: TaskRow["changes"]): TaskRow => ({ id: "t", kind: "task", pr: null, changes }) as TaskRow

test("the strip says how many files changed in words, so it cannot be read as added and removed lines", () => {
  const html = renderToStaticMarkup(<Changed task={task({ added: 3, deleted: 1 })} />)
  expect(html).toContain("4 files")
  expect(html).not.toContain("+3")
  expect(html).not.toContain("−1")
  expect(renderToStaticMarkup(<Changed task={task({ added: 1, deleted: 0 })} />)).toContain("1 file")
  expect(renderToStaticMarkup(<Changed task={task({ added: 0, deleted: 0 })} />)).toContain("No changes")
})
