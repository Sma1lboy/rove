import { beforeEach, expect, test, vi } from "vitest"

const far = vi.hoisted(() => vi.fn())
vi.mock("@sma1lboy/rove-core/machines/forward.ts", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  machineRequest: far,
  requireMachine: (alias: string) => ({ alias }),
}))

import { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { MachineFeed } from "@sma1lboy/rove-client/machines/feed.ts"
import { ApiError } from "@sma1lboy/rove-core/lib/pure/api-error.ts"
import { deleteTaskFlow, renameTaskFlow } from "../../src/tui/lib/task-actions"

const lost = new ApiError("may or may not have happened", "MACHINE_NO_ANSWER", { hint: "look there" })
const offline = new ApiError("box did not answer", "MACHINE_UNREACHABLE")

function open() {
  let push: (frame: object) => void = () => {}
  const here = vi.fn(async () => ({}))
  const client = {
    request: here,
    onLifecycle: () => {},
    on: (_name: string, handler: (frame: object) => void) => {
      push = handler
    },
  }
  const orch = new RemoteOrchestrator(client as never)
  const feed = new MachineFeed(orch)
  push({
    name: "machines",
    payload: {
      machines: [{ alias: "box", hostLabel: "box", state: "online" }],
      tasks: [{ id: "a", title: "a", repo: "/r", origin: { machineId: "box", hostLabel: "box" } }],
      live: {},
    },
  })
  const errors: string[] = []
  const deleted: string[] = []
  const ctx = {
    orch,
    tasks: () => feed.tasksSignal().get(),
    confirm: async () => true,
    promptText: async () => "new",
    logger: { error: () => {} },
    logPrefix: "",
    notifyError: (message: string) => void errors.push(message),
    onTaskDeleted: (id: string) => void deleted.push(id),
  }
  return { orch, ctx, here, errors, deleted }
}

beforeEach(() => void far.mockReset())

test("a session on another computer is renamed, pinned, archived and deleted there, not looked up here", async () => {
  far.mockResolvedValue({ tasks: [] })
  const { orch, here } = open()
  await orch.setPinned("a", true)
  await orch.archivePreflight("a")
  await orch.archiveTask("a", true)
  await orch.setTitle("a", "new")
  await orch.deleteTask("a")
  expect(far.mock.calls.map(([entry, name]) => [entry.alias, name])).toEqual(
    ["task.pin", "task.archivePreflight", "task.archive", "task.rename", "task.delete"].map((name) => ["box", name]),
  )
  expect(here).not.toHaveBeenCalled()
  await orch.setTitle("mine", "new")
  expect(here).toHaveBeenCalledWith("task.rename", { taskId: "mine", title: "new" })
})

test("a delete the other computer did not do keeps the session's tabs and says why", async () => {
  far.mockRejectedValue(offline)
  const { ctx, errors, deleted } = open()
  await deleteTaskFlow(ctx as never, "a")
  expect(deleted).toEqual([])
  expect(errors).toEqual(['Couldn\'t delete "a": box did not answer'])
})

test("an answer that never came is not reported as a failure", async () => {
  far.mockRejectedValue(lost)
  const { ctx, errors } = open()
  await deleteTaskFlow(ctx as never, "a")
  await renameTaskFlow(ctx as never, "a")
  expect(errors).toEqual(Array(2).fill("may or may not have happened — look there"))
})
