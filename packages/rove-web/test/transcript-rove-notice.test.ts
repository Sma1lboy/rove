import { expect, test } from "bun:test"
import { parseNotice } from "../src/transcript/transcript-data.ts"

test("a message another session sent reads as a row naming the sender, without the reply instructions", () => {
  const peer =
    '[ROVE PEER] from task 01M999EVW72R7R0Q0MDTK8JRS7 (Rove agent skill /rove, read it once per session; reply only if it changes what I do next: `rove api send --task-id 01M9 --tab tab-1 --prompt "<text>"`)\n\nsucceeded: main is green again (branch fix/main-3037, PR #3060)\n\n## What I did\n\nUpdated the goldens.'
  expect(parseNotice(peer)).toEqual({
    kind: "peer",
    rove: "peer",
    from: "01M999EVW72R7R0Q0MDTK8JRS7",
    status: "succeeded",
    summary: "main is green again (branch fix/main-3037, PR #3060)",
    details: "succeeded: main is green again (branch fix/main-3037, PR #3060)\n\n## What I did\n\nUpdated the goldens.",
  })
  expect(parseNotice("[ROVE REPORT] Fix main tests failed: the goldens still differ")).toMatchObject({
    rove: "report",
    status: "failed",
  })
  expect(
    parseNotice('[ROVE ROUTINE] "Morning brief" run #4 — when done, report with: rove api report …\n\nList open PRs.'),
  ).toMatchObject({ rove: "routine", summary: "Morning brief", details: "List open PRs." })
  expect(parseNotice("I saw [ROVE PEER] in the log")).toBeNull()
})
