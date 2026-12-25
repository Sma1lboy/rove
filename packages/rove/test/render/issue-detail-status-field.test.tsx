/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import type { Issue } from "@sma1lboy/rove-daemon/daemon/stores/issues-store.ts"
import type { ReactNode } from "react"
import { IssueDetailDialogView, type IssueDetailOutcome } from "../../src/bundled-mods/kanban/issue-detail-dialog"
import { act, renderComponent, settle } from "./harness"

const OPEN_ISSUE: Issue = {
  id: 4,
  title: "Drop the retry loop",
  status: "open" as const,
  created: "2026-08-20",
  body: "It masks the real failure.",
}

const DONE_ISSUE: Issue = { ...OPEN_ISSUE, id: 5, status: "done" }

function drawer(issue: Issue, onSubmit: (outcome: IssueDetailOutcome) => void): ReactNode {
  return (
    <IssueDetailDialogView
      draftKey={crypto.randomUUID()}
      issue={issue}
      engines={["claude"]}
      defaultVendor="claude"
      engineLabel={() => "Claude"}
      orchestrator={null}
      onSubmit={onSubmit}
      onCancel={() => {}}
    />
  )
}

test("tab reaches STATUS and ←/→ steps it, and esc carries the choice out", async () => {
  const outcomes: IssueDetailOutcome[] = []
  const { frame, mockInput } = await renderComponent(
    drawer(OPEN_ISSUE, (o) => outcomes.push(o)),
    {
      width: 120,
      height: 60,
      providers: { dialog: true },
    },
  )
  expect(await frame()).toContain("STATUS")

  act(() => mockInput.pressTab())
  act(() => mockInput.pressTab())
  act(() => mockInput.pressTab())
  act(() => mockInput.pressTab())
  act(() => mockInput.pressArrow("right"))
  act(() => mockInput.pressArrow("right"))

  expect(await frame()).toContain("hold")

  act(() => mockInput.pressEscape())
  await settle()
  expect(outcomes).toHaveLength(1)
  expect(outcomes[0]).toMatchObject({ kind: "close", status: "hold" })
})

test("the engine's effort is picked on the same screen and leaves with the start", async () => {
  const outcomes: IssueDetailOutcome[] = []
  const { frame, mockInput } = await renderComponent(
    drawer(OPEN_ISSUE, (o) => outcomes.push(o)),
    { width: 120, height: 60, providers: { dialog: true } },
  )
  expect(await frame()).not.toContain("EFFORT")

  act(() => mockInput.pressTab({ shift: true }))
  expect(await frame()).toContain("EFFORT")
  act(() => mockInput.pressArrow("right"))
  act(() => mockInput.pressEnter())
  await settle()
  expect(outcomes[0]).toMatchObject({ kind: "start", vendor: "claude", pins: { modelEffort: "low" } })
})

test("a DONE story can be sent back — the one card the drawer could not act on", async () => {
  const outcomes: IssueDetailOutcome[] = []
  const { mockInput } = await renderComponent(
    drawer(DONE_ISSUE, (o) => outcomes.push(o)),
    {
      width: 120,
      height: 60,
      providers: { dialog: true },
    },
  )

  act(() => mockInput.pressTab())
  act(() => mockInput.pressTab())
  act(() => mockInput.pressArrow("right"))
  act(() => mockInput.pressEscape())
  await settle()

  expect(outcomes[0]).toMatchObject({ kind: "close", status: "open" })
})

test("h / l step STATUS exactly like ←/→", async () => {
  const outcomes: IssueDetailOutcome[] = []
  const { frame, mockInput } = await renderComponent(
    drawer(OPEN_ISSUE, (o) => outcomes.push(o)),
    {
      width: 120,
      height: 60,
      providers: { dialog: true },
    },
  )
  expect(await frame()).toContain("STATUS")

  act(() => mockInput.pressTab())
  act(() => mockInput.pressTab())
  act(() => mockInput.pressTab())
  act(() => mockInput.pressTab())
  act(() => mockInput.pressKey("l"))
  act(() => mockInput.pressKey("l"))
  expect(await frame()).toContain("hold")
  act(() => mockInput.pressKey("h"))
  expect(await frame()).toContain("in progress")

  act(() => mockInput.pressEscape())
  await settle()
  expect(outcomes[0]).toMatchObject({ kind: "close", status: "doing" })
})
