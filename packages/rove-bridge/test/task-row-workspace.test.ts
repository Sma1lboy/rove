import { expect, test } from "bun:test"
import type { WorktreeChangesMap } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { taskRows } from "../src/feeds/task-rows.ts"

test.each([
  [undefined, true],
  ["git-worktree", true],
  ["cow-clone", true],
  ["layerfs", false],
  ["borrowed", false],
] as const)("exposes host branch ownership for backend %s", (backend, owns) => {
  const source = {
    id: "task",
    title: "Task",
    repo: "/w/app",
    kind: "task",
    branch: "feat/task",
    status: "in_progress",
    pinned: false,
    worktreePath: "/w/task",
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
    ...(backend ? { workspace: { backend } } : {}),
  } as SerializedTask
  const [row] = taskRows([source], null, [], Date.now())
  expect(row?.ownsBranch).toBe(owns)
})

test("exposes dispatcherTaskId from task.dispatcher for dispatched workers", () => {
  const source = {
    id: "worker-1",
    title: "Fix bug",
    repo: "/w/app",
    kind: "task",
    branch: "fix/bug",
    status: "in_progress",
    pinned: false,
    worktreePath: "/w/worker-1",
    dispatcher: { taskId: "bot-1", tabId: "tab-1" },
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
  } as SerializedTask
  const [row] = taskRows([source], null, [], Date.now())
  expect(row?.dispatcherTaskId).toBe("bot-1")
})

test("a row says its folder is outside git only when the daemon said so", () => {
  const source = {
    id: "t",
    title: "Notes",
    repo: "/notes",
    kind: "dir",
    branch: "",
    status: "in_progress",
    pinned: false,
    worktreePath: "/notes",
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
  } as SerializedTask
  const changes = (map: WorktreeChangesMap | null) =>
    taskRows([source], null, [], Date.now(), { changes: map, tokens: new Map() })[0]?.changes
  expect(changes(new Map([["/notes", "no-repo"]]))).toEqual({ unreadable: true, noRepo: true })
  expect(changes(new Map([["/notes", null]]))).toEqual({ unreadable: true })
  expect(changes(new Map())).toBeUndefined()
})
