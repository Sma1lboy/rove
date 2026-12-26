/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import type { StoredFieldNote } from "@sma1lboy/rove-core/state/issues/field-notes.ts"
import { useEffect, useRef } from "react"
import { FieldNotesDialog, FieldNotesDialogView } from "../../src/tui-react/component/field-notes-dialog"
import { useDialog } from "../../src/tui-react/ui/dialog"
import { act, renderComponent, settle, waitForFrameText } from "./harness"

const NOTES: readonly StoredFieldNote[] = [
  { id: 2, at: "2026-08-20T10:00:00.000Z", text: "tests must run under bun", taskId: "t2", author: "worker-b" },
  { id: 1, at: "2026-08-19T10:00:00.000Z", text: "the daemon needs a restart", taskId: "t1", author: "worker-a" },
]

async function waitUntil(check: () => boolean | Promise<boolean>): Promise<void> {
  const deadline = Date.now() + 3_000
  while (!(await check())) {
    if (Date.now() >= deadline) throw new Error("condition not met within 3000ms")
    await settle(20)
  }
}

function view(opts: { remove?: (id: number) => Promise<boolean> }) {
  return (
    <FieldNotesDialogView
      repo="/repo/x"
      load={() => Promise.resolve(NOTES)}
      {...(opts.remove ? { remove: opts.remove } : {})}
      onClose={() => {}}
    />
  )
}

test("`d` retires the note under the cursor, by ID and not by position", async () => {
  const removed: number[] = []
  const { frame, mockInput } = await renderComponent(
    view({
      remove: async (id) => {
        removed.push(id)
        return true
      },
    }),
    { width: 100, height: 30, providers: { dialog: true } },
  )
  await act(async () => {})
  expect(await frame()).toContain("tests must run under bun")

  act(() => mockInput.pressArrow("down"))
  act(() => mockInput.pressKey("d"))
  await waitForFrameText(frame, "Delete this field note?")
  act(() => mockInput.pressArrow("left"))
  act(() => mockInput.pressEnter())
  await waitUntil(() => removed.length > 0)

  expect(removed).toEqual([1])
})

test("without a remove handler the dialog stays the read-only reader it was", async () => {
  const { frame, mockInput } = await renderComponent(view({}), {
    width: 100,
    height: 30,
    providers: { dialog: true },
  })
  await act(async () => {})
  expect(await frame()).toContain("↑↓ scroll · esc close")

  act(() => mockInput.pressKey("d"))
  expect(await frame()).not.toContain("Delete this field note?")
})

test("declining the confirm keeps the note — the danger confirm opens on Cancel", async () => {
  const removed: number[] = []
  const { frame, mockInput } = await renderComponent(
    view({
      remove: async (id) => {
        removed.push(id)
        return true
      },
    }),
    { width: 100, height: 30, providers: { dialog: true } },
  )
  await act(async () => {})
  act(() => mockInput.pressKey("d"))
  await waitForFrameText(frame, "Delete this field note?")
  act(() => mockInput.pressEnter())
  await waitUntil(async () => !(await frame()).includes("Delete this field note?"))

  expect(removed).toEqual([])
  expect(await frame()).toContain("tests must run under bun")
})

test("confirming a delete leaves the reader open — the confirm stacks, it does not replace", async () => {
  let store: readonly StoredFieldNote[] = NOTES
  function Opener(props: { onDelete: (id: number) => void }) {
    const dialog = useDialog()
    const opened = useRef(false)
    useEffect(() => {
      if (opened.current) return
      opened.current = true
      FieldNotesDialog.show(dialog, {
        repo: "/repo/x",
        orchestrator: {
          listFieldNotes: async () => store,
          deleteFieldNote: async (_repo, id) => {
            props.onDelete(id)
            store = store.filter((n) => n.id !== id)
            return true
          },
        },
      })
    }, [dialog, props.onDelete])
    return null
  }

  const removed: number[] = []
  const { frame, mockInput } = await renderComponent(<Opener onDelete={(id) => removed.push(id)} />, {
    width: 100,
    height: 30,
    providers: { dialog: true },
  })
  await waitForFrameText(frame, "tests must run under bun")

  act(() => mockInput.pressKey("d"))
  await waitForFrameText(frame, "Delete this field note?")

  act(() => mockInput.pressArrow("left"))
  act(() => mockInput.pressEnter())
  await waitForFrameText(frame, "the daemon needs a restart")

  expect(removed).toEqual([2])
  const after = await frame()
  expect(after).not.toContain("Delete this field note?")
  expect(after).toContain("Field notes")
  expect(after).toContain("the daemon needs a restart")
  expect(after).not.toContain("tests must run under bun")
})

test("the reader comes back after a declined and after a failed delete, and the failure is told", async () => {
  const told: string[] = []
  function Opener() {
    const dialog = useDialog()
    const opened = useRef(false)
    useEffect(() => {
      if (opened.current) return
      opened.current = true
      FieldNotesDialog.show(dialog, {
        repo: "/repo/x",
        orchestrator: {
          listFieldNotes: async () => NOTES,
          deleteFieldNote: async () => {
            throw new Error("daemon is gone")
          },
        },
        notifyError: (message) => told.push(message),
      })
    }, [dialog])
    return null
  }
  const { frame, mockInput } = await renderComponent(<Opener />, {
    width: 100,
    height: 30,
    providers: { dialog: true },
  })
  await waitForFrameText(frame, "tests must run under bun")

  act(() => mockInput.pressKey("d"))
  await waitForFrameText(frame, "Delete this field note?")
  act(() => mockInput.pressEnter())
  await waitForFrameText(frame, "the daemon needs a restart")
  expect(told).toEqual([])

  act(() => mockInput.pressKey("d"))
  await waitForFrameText(frame, "Delete this field note?")
  act(() => mockInput.pressArrow("left"))
  act(() => mockInput.pressEnter())
  await waitForFrameText(frame, "the daemon needs a restart")
  expect(told).toEqual(["Couldn't delete the field note: daemon is gone"])
})
