import { expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import type { TaskRow } from "rove-bridge/protocol"
import { fullPath } from "../src/browser/file-home.ts"
import { type FilePlace, jumpTo } from "../src/browser/file-jump.ts"
import { DiffLine } from "../src/diff/diff-line.tsx"
import type { DiffRow } from "../src/diff/diff.ts"

const drawn = (text: string, place: FilePlace) =>
  renderToStaticMarkup(
    <DiffLine
      index={0}
      row={{ kind: "context", text, oldNo: 1, newNo: 1 } as unknown as DiffRow}
      cursor={false}
      noted={false}
      actions={null}
      notes={undefined}
      changed={false}
      syntax={undefined}
      partner={undefined}
      query={undefined}
      jump={jumpTo(place)}
      onClick={() => {}}
      onEditNote={() => {}}
    />,
  )

test("a match far into one long line is drawn and marked", () => {
  const text = `${"a=1;".repeat(8000)}needle()${"b=2;".repeat(8000)}`
  const html = drawn(text, { line: 1, hit: { text: "…a=1;needle()…", ranges: [[5, 11]] } })
  expect(html).toMatch(/data-jump=""[^>]*>needle</)
  expect(html.length).toBeLessThan(6000)
})

test("a column inside a very long word still shows the line", () => {
  expect(drawn("x".repeat(5000), { line: 1, column: 100 })).toContain("x".repeat(500))
})

test("a file is named by its full path, whichever session has it", () => {
  const task = { workspace: "/w/other/", repo: "/repo" } as TaskRow
  expect(fullPath(task, "src/a.ts")).toBe("/w/other/src/a.ts")
  expect(fullPath(task, "/etc/hosts")).toBe("/etc/hosts")
  expect(fullPath({ repo: "ssh://dev@far/srv" } as TaskRow, "src/a.ts")).toBe("src/a.ts")
})
