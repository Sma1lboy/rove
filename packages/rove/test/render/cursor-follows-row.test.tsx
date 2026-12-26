/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import { execSync } from "node:child_process"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { AttentionInboxItem } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { type Task, toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { useState } from "react"
import { useKV } from "../../src/tui-react/context/kv"
import { FileTree } from "../../src/tui-react/panes/filetree/FileTree"
import { AttentionInboxPane } from "../../src/tui-react/workspace/inbox/AttentionInboxPane"
import { act, renderComponent, waitForFrameText } from "./harness"

test("a refresh that adds a file above keeps the file under the cursor", async () => {
  const dir = mkdtempSync(join(tmpdir(), "rove-file-cursor-"))
  execSync("git init -q -b main", { cwd: dir })
  for (const name of ["b.md", "c.md", "d.md"]) writeFileSync(join(dir, name), "x\n")
  const opened: string[] = []
  const h = await renderComponent(
    <FileTree worktreePath={dir} onOpenFile={(path) => opened.push(path)} focused={true} paneWidth={48} />,
    { width: 48, height: 20 },
  )
  await waitForFrameText(h.frame, "d.md")
  await act(async () => {
    h.mockInput.pressKey("j")
    h.mockInput.pressKey("j")
  })
  act(() => h.mockInput.pressEnter())
  expect(opened).toEqual(["d.md"])

  writeFileSync(join(dir, "a.md"), "x\n")
  await act(async () => h.mockInput.pressKey("r"))
  await waitForFrameText(h.frame, "a.md")
  act(() => h.mockInput.pressEnter())
  expect(opened).toEqual(["d.md", "d.md"])
})

const task = (id: string): Task => ({
  id: toTaskId(id),
  title: id,
  repo: "/repos/rove",
  branch: `feat/${id}`,
  worktreePath: `/wt/${id}`,
  kind: "task",
  status: "in_progress",
  createdAt: "2026-08-01T00:00:00.000Z",
  updatedAt: "2026-08-01T00:00:00.000Z",
})
const TASKS = ["one", "two", "three", "four"].map(task)
const item = (taskId: string, minutes: number): AttentionInboxItem => ({
  taskId,
  tabId: null,
  state: "error",
  unread: true,
  at: Date.now() - minutes * 60_000,
})

async function inbox(first: AttentionInboxItem[]) {
  const acted: string[] = []
  let set: (items: AttentionInboxItem[]) => void = () => {}
  function Host() {
    const kv = useKV()
    const [items, setItems] = useState(first)
    set = setItems
    return (
      <AttentionInboxPane
        items={items}
        tasks={TASKS}
        kv={kv}
        onOpen={(row) => acted.push(`open ${row.taskId}`)}
        onOpenTask={() => {}}
        onDelete={(row) => {
          acted.push(`delete ${row.taskId}`)
          setItems((now) => now.filter((it) => it.taskId !== row.taskId))
        }}
        onLater={(row) => {
          acted.push(`later ${row.taskId}`)
          setItems((now) => now.map((it) => (it.taskId === row.taskId ? { ...it, later: true } : it)))
        }}
        onClose={() => {}}
      />
    )
  }
  const h = await renderComponent(<Host />, { width: 90, height: 30, providers: { kv: true, dialog: true } })
  await waitForFrameText(h.frame, "one")
  return { h, acted, set: (items: AttentionInboxItem[]) => act(async () => set(items)) }
}

test("an Inbox item that arrives above does not move the cursor to another item", async () => {
  const start = [item("one", 1), item("two", 2)]
  const { h, acted, set } = await inbox(start)
  act(() => h.mockInput.pressEnter())
  const chosen = acted[0]
  await set([item("four", 0), ...start, item("three", 9)])
  await waitForFrameText(h.frame, "four")
  act(() => h.mockInput.pressEnter())
  expect(acted).toEqual([chosen, chosen] as string[])
})

test("deleting and putting off Inbox items one after another goes down the list", async () => {
  for (const [key, verb] of [
    ["d", "delete"],
    ["s", "later"],
  ] as const) {
    const { h, acted } = await inbox([item("one", 1), item("two", 2), item("three", 3)])
    for (let i = 0; i < 3; i++) await act(async () => h.mockInput.pressKey(key))
    expect([...acted].sort()).toEqual([`${verb} one`, `${verb} three`, `${verb} two`])
    h.destroy()
  }
})
