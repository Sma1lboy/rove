import { expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import type { TaskRow } from "rove-bridge/protocol"
import { PrChip } from "../src/pr-chip.tsx"

const task = {
  id: "t",
  kind: "task",
  repo: "r",
  pr: { lifecycle: "open", checkState: "passing", number: 7 },
} as TaskRow

test("a pull request icon is set in the icon font wherever the sidebar draws it", () => {
  for (const sheet of [false, true]) {
    const html = renderToStaticMarkup(<PrChip tasks={[task]} sheet={sheet} />)
    const icons = html.match(/[\u{e000}-\u{f8ff}]/gu) ?? []
    const inIconFont = html.match(/<span class="[^"]*\bfont-mono\b[^"]*">[\u{e000}-\u{f8ff}]<\/span>/gu) ?? []
    expect(icons.length).toBeGreaterThan(0)
    expect(inIconFont.length).toBe(icons.length)
  }
})
