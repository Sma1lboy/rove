import { expect, test } from "bun:test"
import { parseClaudeScreen } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/screen-chat.ts"
import type { ScreenRow, ScreenRun } from "@sma1lboy/rove-core/types/screen-chat.ts"

const WHITE = "#ffffff"
const GREY = "#999999"
const PICK = "#b1b9f9"
const row = (...runs: (string | ScreenRun)[]): ScreenRow =>
  runs.map((run) => (typeof run === "string" ? { text: run } : run))
const RULE = row({ text: "─".repeat(40), fg: "#888888" })

test("several questions: every one is a tab, with the keys that walk to it from the one on screen", () => {
  const { menu } = parseClaudeScreen([
    RULE,
    row(
      { text: "← ", fg: GREY },
      " ☒ Install ",
      { text: " ☐ Docs site ", fg: "#000000", bg: PICK },
      " ☐ Name  ✔ Submit  →",
    ),
    row(),
    row({ text: "Where do the docs live?", bold: true, fg: WHITE }),
    row(),
    row({ text: "❯", fg: PICK }, " ", { text: "1.", fg: GREY }, " ", { text: "In the repo", fg: PICK }),
    row("  ", { text: "2.", fg: GREY }, " Own site"),
  ])
  expect(menu?.tabs).toEqual([
    { label: "Install", keys: "\x1b[D", done: true },
    { label: "Docs site", keys: "", current: true },
    { label: "Name", keys: "\x1b[C" },
    { label: "Submit", keys: "\x1b[C\x1b[C" },
  ])
  expect(menu?.title).toBe("Where do the docs live?")
})
