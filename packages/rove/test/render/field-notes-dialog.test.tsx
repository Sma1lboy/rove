/** @jsxImportSource @opentui/react */

import { describe, expect, test } from "bun:test"
import type { StoredFieldNote } from "@sma1lboy/rove-core/state/issues/field-notes.ts"
import { FieldNotesDialogView } from "../../src/tui-react/component/field-notes-dialog"
import { renderComponent, waitForFrameText } from "./harness"

function mount(load: () => Promise<readonly StoredFieldNote[]>) {
  return renderComponent(<FieldNotesDialogView repo="/repos/rove" load={load} onClose={() => {}} />, {
    providers: { dialog: true },
    width: 90,
    height: 24,
  })
}

describe("FieldNotesDialogView", () => {
  test("each note shows its text, author and time, newest first", async () => {
    const notes: StoredFieldNote[] = [
      { at: "2026-09-01T10:30:00.000Z", text: "the gotcha", taskId: "t1", author: "fix-the-pty" },
      { at: "2026-08-30T08:00:00.000Z", text: "older lesson", taskId: "t2", author: "seed-branch" },
    ]
    const { frame } = await mount(async () => notes)
    const f = await waitForFrameText(frame, "older lesson")
    expect(f).toContain("the gotcha")
    expect(f).toContain("fix-the-pty")
    expect(f).toContain("older lesson")
    expect(f).toContain("seed-branch")
    expect(f.indexOf("fix-the-pty")).toBeLessThan(f.indexOf("the gotcha"))
    expect(f.indexOf("the gotcha")).toBeLessThan(f.indexOf("older lesson"))
    expect(f).toMatch(/\d{4}-\d{2}-\d{2} \d{2}:\d{2} · fix-the-pty/)
  })

  test("a failed load shows the error instead of staying on Loading", async () => {
    const { frame } = await mount(async () => {
      throw new Error("daemon unreachable")
    })
    const f = await waitForFrameText(frame, "daemon unreachable")
    expect(f).not.toContain("Loading")
  })
})
