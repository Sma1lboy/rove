/** @jsxImportSource @opentui/react */
import { afterEach, beforeEach, expect, it } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { createStateCell } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import { patchStateFile } from "@sma1lboy/rove-core/state/store.ts"
import { terminalTabsKey } from "@sma1lboy/rove-core/state/tabs-persistence.ts"
import { type Task, toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { CommandPalette } from "../../src/tui-react/component/command-palette"
import { openTaskOnTab } from "../../src/tui-react/workspace/host-pages"
import { ShowWorkspace } from "../../src/tui-react/workspace/show-workspace"
import { act, renderComponent, settle, waitForFrameText } from "./harness"

const worktree = "/wt/old-work"
const task: Task = {
  id: toTaskId("old-work"),
  kind: "task",
  title: "Old work",
  repo: "/repos/rove",
  worktreePath: worktree,
  branch: "feat/old",
  status: "in_progress",
  vendor: "claude",
  archived: true,
  createdAt: "2026-12-05T00:00:00Z",
  updatedAt: "2026-12-05T00:00:00Z",
}

const saved = { claude: process.env.CLAUDE_CONFIG_DIR, rove: process.env.ROVE_HOME_DIR }
let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "rove-archived-open-"))
  process.env.CLAUDE_CONFIG_DIR = join(root, "claude")
  process.env.ROVE_HOME_DIR = join(root, "rove")
})
afterEach(() => {
  for (const [key, value] of [
    ["CLAUDE_CONFIG_DIR", saved.claude],
    ["ROVE_HOME_DIR", saved.rove],
  ] as const) {
    if (value === undefined) Reflect.deleteProperty(process.env, key)
    else process.env[key] = value
  }
  rmSync(root, { recursive: true, force: true })
})

const asked: string[] = []
const orchestrator = {
  listTasks: () => [task],
  tasksSignal: () => createStateCell<readonly Task[]>([task]),
  engineTabStatesSignal: () => createStateCell(new Map()),
  archiveTask: async (id: string) => void asked.push(id),
  rpc: { request: async () => ({ turns: [] }) },
} as unknown as RemoteOrchestrator

it("picking an archived session in the palette opens it without restoring it", async () => {
  asked.length = 0
  const opened: string[] = []
  const search = { orchestrator, tasks: [task], openTask: (id: string) => opened.push(id), debounceMs: 60_000 }
  const view = await renderComponent(<CommandPalette actions={[]} search={search} />, {
    providers: { dialog: true },
  })
  await act(async () => {
    view.mockInput.typeText("old work")
    await settle()
  })
  await waitForFrameText(view.frame, "Old work · archived")
  await act(async () => {
    view.mockInput.pressEnter()
    await settle()
  })
  expect(opened).toEqual(["old-work"])
  expect(asked).toEqual([])
  view.destroy()
})

const noop = () => {}

function saveConversation(sessionId: string, asked: string, answered: string): void {
  const dir = join(root, "claude", "projects", worktree.replaceAll("/", "-"))
  mkdirSync(dir, { recursive: true })
  const line = (type: "user" | "assistant", text: string) =>
    JSON.stringify({
      type,
      sessionId,
      cwd: worktree,
      uuid: text,
      timestamp: "2026-12-05T00:00:00Z",
      message: { role: type, content: [{ type: "text", text }] },
    })
  writeFileSync(join(dir, `${sessionId}.jsonl`), `${line("user", asked)}\n${line("assistant", answered)}\n`)
}

const showArchived = (onArchiveTask: (id: string) => void = noop) =>
  renderComponent(
    <ShowWorkspace
      task={task}
      worktree={null}
      orchestrator={orchestrator}
      focused={true}
      onRequestFocus={noop}
      onEditorTabReady={noop}
      onEngineSendReady={noop}
      onEnginePasteReady={noop}
      onDiffTabReady={noop}
      onSpawnChild={noop}
      onQuickFork={noop}
      onArchiveTask={onArchiveTask}
    />,
    { width: 100, providers: { dialog: true } },
  )

it("an archived session shows its conversation, and only enter there restores it", async () => {
  saveConversation("0f0e0d0c-0000-4000-8000-000000000001", "why does it stall", "the lock is never released")
  const restored: string[] = []
  const view = await showArchived((id) => restored.push(id))
  const frame = await waitForFrameText(view.frame, "the lock is never released")
  expect(frame).toContain("why does it stall")
  expect(restored).toEqual([])
  await act(async () => {
    view.mockInput.pressEnter()
    await settle()
  })
  expect(restored).toEqual(["old-work"])
  view.destroy()
})

it("opening an archived session's second tab from search shows that tab's conversation", async () => {
  const first = "0f0e0d0c-0000-4000-8000-000000000001"
  const second = "0f0e0d0c-0000-4000-8000-000000000002"
  saveConversation(first, "why does it stall", "the lock is never released")
  saveConversation(second, "rename the flag", "the flag is renamed")
  const tab = (id: string, sessionId: string) => ({ id, kind: "engine", title: null, vendor: "claude", sessionId })
  patchStateFile({
    [terminalTabsKey(task.id)]: {
      tabs: [tab("tab-1", first), tab("tab-2", second)],
      activeId: "tab-1",
      nextOrdinal: 3,
    },
  })
  openTaskOnTab(noop, noop)(task.id, "tab-2")
  const view = await showArchived()
  const frame = await waitForFrameText(view.frame, "the flag is renamed")
  expect(frame).not.toContain("the lock is never released")
  view.destroy()
})
