/** @jsxImportSource @opentui/react */

import { afterAll, expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { DiffRenderable } from "@opentui/core"
import {
  type DiffComment,
  type DiffCommentsKv,
  buildDiffReview,
  diffCommentsKey,
  unsentComments,
} from "@sma1lboy/rove-core/worktree/diff-comments.ts"
import { useRef, useState } from "react"
import { ToastOverlay } from "../../src/tui-react/component/toast-overlay"
import { PreviewScreen } from "../../src/tui-react/ops/preview"
import { useDiffReview } from "../../src/tui-react/ops/preview-review"
import { act, renderComponent, waitForFrameText } from "./harness"

const DIFF = ["--- a/a.ts", "+++ b/a.ts", "@@ -1,1 +1,3 @@", " const a = 1", "+const b = 2", "+const c = 3"].join("\n")
const REL = "a.ts"

function memoryKv(): DiffCommentsKv & { read: () => readonly DiffComment[] } {
  const store = new Map<string, unknown>()
  return {
    get: (k, d) => store.get(k) ?? d,
    update: (k, mutate) => {
      store.set(k, mutate(store.get(k)))
      return true
    },
    read: () => (store.get(diffCommentsKey("t1")) as DiffComment[] | undefined) ?? [],
  }
}

function ReviewHarness(props: { kv: DiffCommentsKv; deliver: boolean; focused?: boolean; relPath?: string }) {
  const diffRef = useRef<DiffRenderable | null>(null)
  const [, setTick] = useState(0)
  const inner = buildDiffReview(props.kv, "t1", () => props.deliver)
  const review = {
    comments: inner.comments,
    add: (input: Parameters<typeof inner.add>[0]) => {
      inner.add(input)
      setTick((n) => n + 1)
    },
    remove: (id: string) => {
      inner.remove(id)
      setTick((n) => n + 1)
    },
    send: (worktreePath?: string) => {
      const ok = inner.send(worktreePath)
      setTick((n) => n + 1)
      return ok
    },
  }
  const { footer } = useDiffReview({
    review,
    relPath: props.relPath ?? REL,
    worktree: "/nonexistent",
    diffText: DIFF,
    focused: props.focused ?? true,
    diffRef,
  })
  return (
    <box flexDirection="column" flexGrow={1}>
      <box flexGrow={1}>
        <diff
          ref={(r: DiffRenderable | null) => {
            diffRef.current = r
          }}
          diff={DIFF}
          view="unified"
          wrapMode="none"
          showLineNumbers={true}
        />
      </box>
      {footer}
      <ToastOverlay />
    </box>
  )
}

async function writeNote(
  handle: Awaited<ReturnType<typeof renderComponent>>,
  body: string,
  location: string,
): Promise<void> {
  await act(async () => {
    await handle.mockInput.typeText("c")
  })
  await waitForFrameText(handle.frame, location)
  await act(async () => {
    await handle.mockInput.typeText(body)
  })
  await act(async () => {
    handle.mockInput.pressEnter()
  })
  await waitForFrameText(handle.frame, "notes: 1")
}

test("s keeps the notes unsent and says why when there is no engine session", async () => {
  const kv = memoryKv()
  const handle = await renderComponent(<ReviewHarness kv={kv} deliver={false} />, {
    width: 80,
    height: 20,
    providers: { dialog: true, notifications: true },
  })
  await waitForFrameText(handle.frame, "notes: 0")
  await writeNote(handle, "please rename this", "Review note")
  expect(await handle.frame()).toContain("notes: 1 · 1 unsent")

  await act(async () => {
    await handle.mockInput.typeText("s")
  })
  expect(await waitForFrameText(handle.frame, "No engine session")).toContain("No engine session")
  expect(await handle.frame()).toContain("notes: 1 · 1 unsent")
  expect(unsentComments(kv.read())).toHaveLength(1)
})

test("s still marks them sent once delivery answers", async () => {
  const kv = memoryKv()
  const handle = await renderComponent(<ReviewHarness kv={kv} deliver={true} />, {
    width: 80,
    height: 20,
    providers: { dialog: true, notifications: true },
  })
  await waitForFrameText(handle.frame, "notes: 0")
  await writeNote(handle, "please rename this", "Review note")
  await act(async () => {
    await handle.mockInput.typeText("s")
  })
  expect(await waitForFrameText(handle.frame, "notes: 1 · 0 unsent")).toContain("notes: 1 · 0 unsent")
  expect(unsentComments(kv.read())).toHaveLength(0)
})

test("x drops the note under the cursor", async () => {
  const kv = memoryKv()
  const handle = await renderComponent(<ReviewHarness kv={kv} deliver={false} />, {
    width: 80,
    height: 20,
    providers: { dialog: true, notifications: true },
  })
  await waitForFrameText(handle.frame, "notes: 0")
  await writeNote(handle, "typo", "Review note")
  expect(await handle.frame()).toContain("notes: 1")

  await act(async () => {
    await handle.mockInput.typeText("x")
  })
  expect(await waitForFrameText(handle.frame, "notes: 0 · 0 unsent")).toContain("notes: 0 · 0 unsent")
  expect(kv.read()).toHaveLength(0)
})

const scratch = mkdtempSync(join(tmpdir(), "rove-preview-reload-"))
afterAll(() => {
  rmSync(scratch, { recursive: true, force: true })
})

test("r re-reads the file the diff tab is showing", async () => {
  writeFileSync(join(scratch, "note.txt"), "FIRST CONTENT\n")
  const { frame, mockInput } = await renderComponent(
    <PreviewScreen worktree={scratch} relPath="note.txt" focused={true} onClose={() => {}} />,
    { width: 60, height: 12, providers: { dialog: true, notifications: true } },
  )
  await waitForFrameText(frame, "FIRST CONTENT")

  writeFileSync(join(scratch, "note.txt"), "SECOND CONTENT\n")
  expect(await frame()).not.toContain("SECOND CONTENT")

  mockInput.typeText("r")
  await waitForFrameText(frame, "SECOND CONTENT")
})

test("the footer offers the focus chord instead of chords that cannot fire", async () => {
  const kv = memoryKv()
  const unfocused = await renderComponent(<ReviewHarness kv={kv} deliver={false} focused={false} />, {
    width: 80,
    height: 20,
    providers: { dialog: true, notifications: true },
  })
  const idle = await waitForFrameText(unfocused.frame, "ctrl+q to focus")
  expect(idle).not.toContain("s send · r reload")

  const focused = await renderComponent(<ReviewHarness kv={kv} deliver={false} focused={true} />, {
    width: 80,
    height: 20,
    providers: { dialog: true, notifications: true },
  })
  await waitForFrameText(focused.frame, "s send · r reload")
})
