/** @jsxImportSource @opentui/react */
import { afterAll, beforeAll, expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createStateCell } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import { toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { useEffect } from "react"
import { KanbanPage } from "../../src/bundled-mods/kanban/kanban-page"
import { ToastOverlay } from "../../src/tui-react/component/toast-overlay"
import { useNotifications } from "../../src/tui-react/context/notifications"
import { Terminal } from "../../src/tui-react/panes/terminal/Terminal"
import { useWorkspaceSelection } from "../../src/tui-react/workspace/hooks/use-workspace-selection"
import { MockTaskPty } from "../../src/tui/panes/terminal/pty-mock"
import { type PtyFactory, PtyRegistry } from "../../src/tui/panes/terminal/registry"
import { renderComponent, settle, waitForFrameText } from "./harness"

let previousHome: string | undefined
beforeAll(() => {
  previousHome = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-silent-failure-"))
})
afterAll(() => {
  if (previousHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = previousHome
})

const REPO = "/repos/rove"
const BROKEN = "/repos/broken"

function issue(id: number, over: Record<string, unknown> = {}) {
  return { id, title: `story-${id}`, status: "open", created: "2026-08-01", body: "", ...over }
}

async function frameShowing(
  frame: () => Promise<string>,
  needles: readonly string[],
  timeoutMs = 4_000,
): Promise<string> {
  const deadline = Date.now() + timeoutMs
  let text = await frame()
  while (!needles.every((n) => text.includes(n)) && Date.now() < deadline) {
    await settle(50)
    text = await frame()
  }
  return text
}

test("kanban: a rejected detail-drawer edit shows an error toast, not the stale card", async () => {
  const orch = {
    listTasks: () => [{ repo: REPO }],
    listIssueRepos: async () => [REPO],
    listIssues: async () => ({ repoRoot: REPO, exists: true, nextId: 9, issues: [issue(1)] }),
    activeTaskSignal: () => ({ get: () => null }),
    mutateIssue: async () => {
      throw new Error("issues store is read-only")
    },
  } as never
  const { frame, mockInput } = await renderComponent(
    <>
      <KanbanPage
        orchestrator={orch}
        focused={true}
        onClose={() => {}}
        onStartChat={async () => {}}
        onOpenTask={() => {}}
      />
      <ToastOverlay />
    </>,
    { width: 120, height: 30, providers: { dialog: true, kv: true, notifications: true } },
  )
  await frameShowing(frame, ["story-1"])
  mockInput.pressArrow("down")
  await frame()
  mockInput.pressEnter()
  expect(await frameShowing(frame, ["TITLE"])).toContain("TITLE")
  mockInput.pressTab()
  await frame()
  mockInput.pressTab()
  await frame()
  mockInput.typeText("-edited")
  expect(await frameShowing(frame, ["story-1-edited"])).toContain("story-1-edited")
  mockInput.pressEscape()
  const text = await frameShowing(frame, ["✕", "Couldn't save story #1"])
  expect(text).toContain("✕")
  expect(text).toContain("Couldn't save story #1")
}, 15_000)

test("kanban: a project whose issue read rejects keeps its slot, says why, and toasts", async () => {
  const reads: Record<string, () => Promise<unknown>> = {
    [REPO]: async () => ({ repoRoot: REPO, exists: true, nextId: 9, issues: [issue(1)], skipped: 0 }),
    [BROKEN]: async () => {
      throw new Error("JSON Parse error: Unterminated string")
    },
  }
  const orch = {
    listTasks: () => [{ repo: REPO }, { repo: BROKEN }],
    listIssueRepos: async () => [REPO, BROKEN],
    listIssues: async (repo: string) => reads[repo](),
    activeTaskSignal: () => ({ get: () => null }),
    mutateIssue: async () => {},
  } as never
  const { frame, mockInput } = await renderComponent(
    <>
      <KanbanPage
        orchestrator={orch}
        focused={true}
        onClose={() => {}}
        onStartChat={async () => {}}
        onOpenTask={() => {}}
      />
      <ToastOverlay />
    </>,
    { width: 120, height: 30, providers: { dialog: true, kv: true, notifications: true } },
  )
  const first = await frameShowing(frame, ["1/2", "✕", "Couldn't read stories for", "Unterminated string"])
  expect(first).toContain("1/2")
  expect(first).toContain("✕")
  expect(first).toContain("Couldn't read stories for")

  expect(first).toContain("Couldn't read this workspace's stories")
  expect(first).toContain("Unterminated string")

  mockInput.pressTab()
  const second = await frameShowing(frame, ["story-1"])
  expect(second).toContain("story-1")
  expect(second).not.toContain("Couldn't read this workspace's stories")
}, 15_000)

function failFirstSpawn() {
  const spawns: PtyFactory[] = [
    () => {
      throw new Error("spawn /bin/nope ENOENT")
    },
    (opts) => {
      const pty = new MockTaskPty(opts)
      pty.feed("recovered-shell-prompt$ ")
      return pty
    },
  ]
  let attempt = 0
  const registry = new PtyRegistry((opts) => (spawns[attempt++] as PtyFactory)(opts))
  return { registry, attempts: () => attempt }
}

test("terminal: F5 recovers a failed acquire, and the pane says so", async () => {
  const { registry, attempts } = failFirstSpawn()

  const { frame, mockInput } = await renderComponent(
    <Terminal taskId="t1" cwd="/repos/rove" focused={true} registry={registry} />,
    { width: 80, height: 16, providers: { dialog: true, kv: true, notifications: true } },
  )
  const failed = await waitForFrameText(frame, "terminal unavailable")
  expect(failed).toContain("terminal unavailable")
  expect(failed).toContain("F5")
  expect(failed).not.toContain("recovered-shell-prompt")

  mockInput.pressKey("\x1b[15~")

  const recovered = await waitForFrameText(frame, "recovered-shell-prompt")
  expect(recovered).not.toContain("terminal unavailable")
  expect(attempts()).toBe(2)
})

test("terminal: clicking the retry hint recovers a failed acquire", async () => {
  const { registry, attempts } = failFirstSpawn()
  const { frame, mockMouse } = await renderComponent(
    <Terminal taskId="t1" cwd="/repos/rove" focused={true} registry={registry} />,
    { width: 80, height: 16, providers: { dialog: true, kv: true, notifications: true } },
  )
  const rows = (await waitForFrameText(frame, "F5 tries again")).split("\n")
  const y = rows.findIndex((row) => row.includes("F5 tries again"))
  expect(y).toBeGreaterThanOrEqual(0)
  await mockMouse.click((rows[y] ?? "").indexOf("F5 tries again") + 1, y)
  await waitForFrameText(frame, "recovered-shell-prompt")
  expect(attempts()).toBe(2)
})

function SelectionHarness(props: { orch: never; notifyError: (m: string) => void }) {
  const selection = useWorkspaceSelection({
    orch: props.orch,
    tasks: [
      {
        id: toTaskId("t1"),
        title: "story task",
        repo: "/repos/rove",
        branch: "feat/x",
        worktreePath: "",
        kind: "task",
        status: "backlog",
        pinned: false,
        vendor: "claude",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
    ],
    narrow: false,
    focusWorkspace: () => {},
    kv: { store: {}, set: () => {} },
    notifyError: props.notifyError,
  })
  // biome-ignore lint/correctness/useExhaustiveDependencies: mount-only by design.
  useEffect(() => {
    void selection.activateTask("t1")
  }, [])
  return <text>workspace</text>
}

test("workspace: Enter on an unmaterializable task raises a toast, not just a log line", async () => {
  const orch = {
    activeTaskSignal: () => createStateCell<string | null>(null),
    setActiveTask: async () => {},
    reportUiEvent: () => {},
    ensureWorktree: async () => {
      throw new Error("fatal: not a git repository (or any of the parent directories): .git")
    },
  } as never

  function Harness() {
    const notif = useNotifications()
    return (
      <SelectionHarness
        orch={orch}
        notifyError={(message) => notif.notify({ kind: "error", taskId: "", tabId: "", title: message })}
      />
    )
  }

  const { frame } = await renderComponent(
    <>
      <Harness />
      <ToastOverlay />
    </>,
    { width: 100, height: 20, providers: { dialog: true, kv: true, notifications: true } },
  )
  const text = await waitForFrameText(frame, "isn't a git repo yet")
  expect(text).toContain("✕")
  expect(text).toContain("isn't a git repo yet")
})
