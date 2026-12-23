import { beforeEach, expect, test, vi } from "vitest"

const mocks = vi.hoisted(() => ({ forward: vi.fn(), choice: vi.fn(), confirm: vi.fn(), engine: vi.fn() }))
vi.mock("@opentui/react", () => ({ useRenderer: () => null }))
vi.mock("../../src/tui-react/workspace/actions/use-session-action", () => ({
  useSessionAction: () => () => new AbortController().signal,
}))
vi.mock("../../src/tui-react/lib/use-latest", () => ({ useLatest: <T>(value: T) => ({ current: value }) }))
vi.mock("../../src/tui-react/ui/task-dialog-adapters", () => ({ buildBaseCreateTaskContext: (opts: object) => opts }))
vi.mock("../../src/tui-react/component/engine-picker-dialog", () => ({ EnginePickerDialog: { show: mocks.engine } }))
vi.mock("../../src/tui-react/ui/dialog-choice", () => ({ DialogChoice: { show: mocks.choice } }))
vi.mock("../../src/tui-react/ui/dialog-confirm", () => ({ DialogConfirm: { show: mocks.confirm } }))
vi.mock("@sma1lboy/rove-core/machines/forward.ts", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  forwardVerb: mocks.forward,
  requireMachine: (alias: string) => ({ alias }),
}))
vi.mock("@sma1lboy/rove-core/machines/remote-workspace.ts", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  linkedWorktree: () => ({ machine: "dev", taskId: "code" }),
}))

import { syncBaseOp } from "@sma1lboy/rove-client/client/remote-orchestrator-writes.ts"
import { t } from "@sma1lboy/rove-core/i18n/index.ts"
import { ApiError } from "@sma1lboy/rove-core/lib/pure/api-error.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { useWorkspaceTaskActions } from "../../src/tui-react/workspace/actions/host-task-actions"
import { setMachineHub } from "../../src/tui-react/workspace/hub-singleton"

const EXTRA = [{ name: "api", repo: "/r/api", branch: "feat", worktreePath: "/wt/api" }]
const PR = { url: "https://github.com/o/web/pull/7" }

function open(over: object, orchestrator: object = {}) {
  const toasts: string[] = []
  const toast = (message: string) => void toasts.push(message)
  const task = { id: "a", title: "a", repo: "/r/web", branch: "feat", worktreePath: "/wt/web", ...over } as Task
  const actions = useWorkspaceTaskActions({
    orchestrator,
    tasks: () => [task],
    dialog: {},
    notifyError: toast,
    notifyInfo: toast,
    notifyNeedsInput: toast,
    t,
    selectedId: () => "a",
  } as never)
  return { actions, toasts }
}

const dialogs = () => mocks.choice.mock.calls.map((call) => call[1].message as string)

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, "error").mockImplementation(() => {})
  mocks.confirm.mockResolvedValue(true)
})

function there(second: object) {
  const repos = [
    { name: "web", branch: "feat", pushed: true, pr: PR },
    { name: "api", branch: "feat", ...second },
  ]
  const rows = repos.map(({ name }) => ({ name, status: "ready" }))
  const answers: Record<string, object> = {
    "get-task": { task: { branch: "feat", worktreePath: "/far/web", extraRepos: EXTRA } },
    land: {
      branch: "feat",
      landedOn: "main",
      baseDir: "/far",
      repos: rows,
      prs: [{ state: "merged", number: 3, repo: "web", base: "main", newCommits: 0 }],
    },
    publish: { branch: "feat", pushed: true, pr: PR, repos },
  }
  mocks.forward.mockImplementation(async (_entry, verb: string) => ({ ok: true, result: answers[verb] }))
}

test("pushing two repositories where the second is refused names it and says why", async () => {
  const error =
    "git push to origin failed: To github.com:o/api.git\n ! [rejected] feat -> feat (fetch first)\nerror: failed to push"
  there({ pushed: false, pr: null, error })
  const { actions, toasts } = open({ workspace: { backend: "remote" } })
  await actions.landTask("a")
  expect(mocks.confirm.mock.calls[0]?.[2]).toContain("2 repositories on dev")
  expect(toasts).toEqual([])
  expect(dialogs()).toEqual([
    `Pushed 1 of 2 repositories\nweb: PR ${PR.url}\napi: not pushed: ! [rejected] feat -> feat (fetch first)`,
  ])
})

test("pushing two repositories that both go up says how many", async () => {
  there({ pushed: true, pr: PR })
  const { actions, toasts } = open({ workspace: { backend: "remote" } })
  await actions.landTask("a")
  expect(toasts).toEqual(["Pushed 2 of 2 repositories"])
  expect(dialogs()).toEqual([])
})

test("a computer whose older Rove pushed only the first repository is not reported as a success", async () => {
  const { forwardVerb } = await vi.importActual<typeof import("@sma1lboy/rove-core/machines/forward.ts")>(
    "@sma1lboy/rove-core/machines/forward.ts",
  )
  const task = { id: "code", repo: "/far/web", branch: "feat", worktreePath: "/far/web", extraRepos: EXTRA }
  const answers: Record<string, object> = {
    "get-task": { task },
    land: { branch: "feat", landedOn: "main", baseDir: "/far" },
    publish: { branch: "feat", pushed: true, pr: PR },
  }
  vi.spyOn(RoveDaemonClient.prototype, "connect").mockResolvedValue(undefined as never)
  vi.spyOn(RoveDaemonClient.prototype, "request").mockImplementation(async (name, payload) =>
    name === "task.get" ? { task } : { ok: true, result: answers[(payload as { verb: string }).verb] },
  )
  mocks.forward.mockImplementation((_entry, verb: string, params) =>
    forwardVerb({ alias: "dev", host: "dev", auth: { kind: "key" } }, verb, params, "unused"),
  )
  const { actions, toasts } = open({ workspace: { backend: "remote" } })
  await actions.landTask("a")
  expect(toasts).toEqual([])
  expect(dialogs()).toEqual([
    `Pushed 1 of 2 repositories\nweb: PR ${PR.url}\napi: not pushed: the Rove on dev is too old to push more than the first repository; update it there and push again`,
  ])
})

test("a push whose other repositories could not be checked says so instead of reading as done", async () => {
  there({ pushed: true, pr: PR })
  const answer = mocks.forward.getMockImplementation() as (entry: object, verb: string) => Promise<object>
  mocks.forward.mockImplementation(async (entry: object, verb: string) =>
    verb === "publish"
      ? { ok: true, result: { branch: "feat", pushed: true, pr: PR, othersUnread: true } }
      : answer(entry, verb),
  )
  const { actions, toasts } = open({ workspace: { backend: "remote" } })
  await actions.landTask("a")
  expect(toasts).toEqual([])
  expect(dialogs()).toEqual([
    `Pushed "feat", one repository. dev did not say whether this session has others, so any others may not be pushed. Check there.\n${PR.url}`,
  ])
})

test("a push whose answer never came is not called a failed push", async () => {
  there({ pushed: true, pr: PR })
  const answer = mocks.forward.getMockImplementation() as (entry: object, verb: string) => Promise<object>
  const error = { code: "MACHINE_NO_ANSWER", message: "may or may not have happened" }
  mocks.forward.mockImplementation(async (entry: object, verb: string) =>
    verb === "publish" ? { ok: false, error } : answer(entry, verb),
  )
  const { actions } = open({ workspace: { backend: "remote" } })
  await actions.landTask("a")
  expect(dialogs()).toEqual([error.message])
})

test("landing two repositories names both, and one that fails says which and what already landed", async () => {
  const landPreflight = async () => ({ branch: "feat", landedOn: "main", baseDir: "/r/web" })
  const row = { status: "landed" }
  const repos = [
    { ...row, name: "web" },
    { ...row, name: "api" },
  ]
  const landTask = vi.fn(async () => ({ branch: "feat", landedOn: "main", commit: "abc", repos }))
  const { actions, toasts } = open({ extraRepos: EXTRA }, { landPreflight, landTask })
  await actions.landTask("a")
  expect(toasts).toEqual(["Landed 2 repositories: web, api"])
  landTask.mockRejectedValueOnce(new Error("LAND_FAILED: disk (stopped at api; already landed: web)"))
  await actions.landTask("a")
  expect(dialogs()).toEqual(["Land failed: LAND_FAILED: disk (stopped at api; already landed: web)"])
})

test("syncing two repositories where the second conflicts names it", async () => {
  const repos = [
    { name: "web", ok: true, baseRef: "main" },
    { name: "api", ok: false, code: "SYNC_CONFLICT", error: "SYNC_CONFLICT: a.ts" },
  ]
  const client = { request: async () => ({ result: { baseRef: "main", alreadyCurrent: false, repos } }) }
  const { actions, toasts } = open({ extraRepos: EXTRA }, { syncBase: (id: string) => syncBaseOp(client as never, id) })
  expect(await actions.syncBase("a")).toBe(false)
  expect(toasts).toEqual([])
  expect(dialogs()).toEqual(["Merge conflict — resolve then commit: api: a.ts"])
})

test("why another computer did not archive a session is shown whole, not cut to a toast", async () => {
  const origin = { machineId: "box", hostLabel: "box" }
  setMachineHub({ tasksSignal: () => ({ get: () => [{ id: "a", origin }] }) } as never)
  const why = "box did not answer, so nothing was done there"
  const unknown = "the link dropped, so it may or may not have happened"
  const archiveTask = vi
    .fn()
    .mockRejectedValueOnce(new ApiError(why, "MACHINE_UNREACHABLE"))
    .mockRejectedValueOnce(new ApiError(unknown, "MACHINE_NO_ANSWER"))
  const { actions, toasts } = open({ origin }, { archivePreflight: async () => [], archiveTask })
  await actions.archiveTask("a")
  await actions.archiveTask("a")
  setMachineHub(null)
  expect(toasts).toEqual([])
  expect(dialogs()).toEqual([`Couldn't archive: ${why}`, unknown])
})

test("changing the engine of a session on another computer lists the engines installed there", async () => {
  const origin = { machineId: "box", hostLabel: "box" }
  setMachineHub({ tasksSignal: () => ({ get: () => [{ id: "a", origin }] }) } as never)
  const engines = [
    { id: "kimi", installed: true },
    { id: "codex", installed: false },
  ]
  mocks.forward.mockResolvedValueOnce({ ok: true, result: { engines } })
  const { actions, toasts } = open({ origin, vendor: "kimi" })
  await actions.pickVendor("a")
  expect(mocks.engine.mock.calls[0]?.[1]).toMatchObject({ engines: ["kimi"], current: "kimi" })
  expect(toasts).toEqual(["Reading the engines on box…"])

  mocks.forward.mockResolvedValueOnce({ ok: false, error: { code: "MACHINE_UNREACHABLE", message: "box is off" } })
  await actions.pickVendor("a")
  setMachineHub(null)
  expect(mocks.engine).toHaveBeenCalledTimes(1)
  expect(dialogs()).toEqual(["Couldn't switch the engine: box is off"])
})
