import { expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import type { TaskRow } from "rove-bridge/protocol"
import { PrChip } from "../src/review/pr-chip.tsx"

const task = {
  id: "t",
  kind: "task",
  repo: "r",
  pr: { lifecycle: "open", checkState: "passing", number: 7 },
} as TaskRow

test("a pull request icon is drawn, not a font character, wherever the sidebar shows it", () => {
  for (const sheet of [false, true]) {
    const html = renderToStaticMarkup(<PrChip tasks={[task]} sheet={sheet} />)
    expect(html).toContain("tabler-icon-git-pull-request")
    expect(html).not.toMatch(/[\u{e000}-\u{f8ff}]/u)
  }
})
