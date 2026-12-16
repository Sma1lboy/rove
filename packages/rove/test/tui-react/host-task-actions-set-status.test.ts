import { beforeEach, describe, expect, test, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  statusPickerShow: vi.fn(),
  copyTextToSystemClipboard: vi.fn(),
  copyToClipboardOSC52: vi.fn(),
}))

vi.mock("@opentui/react", () => ({
  useRenderer: () => ({ copyToClipboardOSC52: mocks.copyToClipboardOSC52 }),
}))
vi.mock("../../src/tui-react/workspace/actions/use-session-action", () => ({ useSessionAction: () => vi.fn() }))
vi.mock("../../src/tui-react/lib/use-latest", () => ({
  useLatest: <T>(value: T) => ({ current: value }),
}))
vi.mock("../../src/tui/lib/clipboard-copy", () => ({
  copyTextToSystemClipboard: mocks.copyTextToSystemClipboard,
}))

vi.mock("../../src/tui-react/component/status-picker-dialog", () => ({
  StatusPickerDialog: { show: mocks.statusPickerShow },
}))
vi.mock("../../src/tui-react/component/branch-picker-dialog", () => ({
  BranchPickerDialog: { show: vi.fn() },
}))
vi.mock("../../src/tui-react/ui/task-dialog-adapters", () => ({
  buildBaseCreateTaskContext: vi.fn((opts: Record<string, unknown>) => ({
    orch: opts.orch,
    tasks: opts.tasks,
    logPrefix: opts.logPrefix,
    logger: { error: vi.fn() },
    notifyError: opts.notifyError,
    notifyInfo: opts.notifyInfo,
  })),
}))

import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { type Task, toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { useWorkspaceTaskActions } from "../../src/tui-react/workspace/actions/host-task-actions"

const DIALOG = { id: "dialog" } as never

function task(id: string, over: Partial<Task> = {}): Task {
  return {
    id: toTaskId(id),
    title: id,
    repo: "/repos/rove",
    branch: `feat/${id}`,
    worktreePath: `/wt/${id}`,
    kind: "task",
    status: "in_progress",
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z",
    ...over,
  } as Task
}

function makeActions(tasks: readonly Task[]) {
  const setStatus = vi.fn(async (_id: string, _status: string) => {})
  const notifyError = vi.fn()
  const actions = useWorkspaceTaskActions({
    orchestrator: { setStatus } as unknown as RemoteOrchestrator,
    tasks: () => tasks,
    promptNewTask: async () => undefined,
    dialog: DIALOG,
    notifyError,
    notifyInfo: vi.fn(),
    notifyNeedsInput: vi.fn(),
    t: (key: string) => key,
    selectedId: () => null,
    setSelectedId: vi.fn(),
    selectedTask: () => undefined,
    activateTask: vi.fn(async () => {}),
    forgetTaskTabs: vi.fn(),
  })
  return { actions, setStatus, notifyError }
}

describe("setStatus (workspace host)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  test("opens the picker on the task's CURRENT status and writes the pick", async () => {
    mocks.statusPickerShow.mockResolvedValueOnce("in_review")
    const { actions, setStatus } = makeActions([task("a", { status: "in_progress" })])

    await actions.setStatus("a")

    expect(mocks.statusPickerShow).toHaveBeenCalledWith(DIALOG, { current: "in_progress" })
    expect(setStatus).toHaveBeenCalledWith("a", "in_review")
  })
})

describe("copyTaskField (workspace host)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  test("routes the branch through the system clipboard AND the renderer's OSC52", () => {
    const { actions } = makeActions([task("a", { branch: "feat/copy-me" })])

    actions.copyTaskField("a", "branch")

    expect(mocks.copyTextToSystemClipboard).toHaveBeenCalledTimes(1)
    const [text, osc52] = mocks.copyTextToSystemClipboard.mock.calls[0] as [string, (t: string) => void]
    expect(text).toBe("feat/copy-me")
    osc52("payload")
    expect(mocks.copyToClipboardOSC52).toHaveBeenCalledWith("payload")
  })
})
