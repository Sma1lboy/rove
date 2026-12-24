import { findBinding } from "@sma1lboy/rove-client/keys/keybindings.ts"
import { type Task, toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { describe, expect, test } from "vitest"
import type { TreeRow } from "../../src/tui/panes/sidebar/tree-core"
import { treeMenuItems } from "../../src/tui/panes/sidebar/tree-menu"

function task(over: Partial<Task> = {}): Task {
  return {
    id: toTaskId("a"),
    title: "a",
    repo: "/repos/rove",
    branch: "feat/a",
    worktreePath: "/wt/a",
    kind: "task",
    status: "in_progress",
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z",
    ...over,
  }
}

const projectRow: TreeRow = {
  kind: "project",
  machineId: "local",
  id: "/repos/rove",
  repo: "/repos/rove",
  label: "rove",
  depth: 0,
}
const worktreeRow = (over: Partial<Task> = {}): TreeRow => ({ kind: "worktree", id: "a", task: task(over), depth: 1 })

const actions = (row: TreeRow, ctx = {}) => treeMenuItems(row, ctx).map((item) => item.action)

describe("treeMenuItems", () => {
  test("a session whose code is on another computer offers to push it there, not to merge here", () => {
    const row = worktreeRow({ kind: "dir", branch: "" })
    expect(actions(row)).not.toContain("land")
    const items = treeMenuItems(row, { codeAway: "files" })
    expect(items.find((item) => item.action === "land")?.labelKey).toBe("tasks.menu.publish")
    expect(items.map((item) => item.action)).toContain("syncBase")
  })

  test("a session on another computer leaves out what can only be done from Rove on that computer", () => {
    const row = worktreeRow({ hasPrompt: true, prStatus: { checkState: "failing" } as never })
    const there = actions(row, { codeAway: "session" })
    expect(actions(row).filter((action) => !there.includes(action))).toEqual([
      "newChat",
      "continueEngine",
      "runAgain",
      "openEditor",
      "fixChecks",
    ])
  })

  test("a bot's row offers rename, pin, copy, hide and deleting the bot, and none of the session verbs", () => {
    const row = worktreeRow({ kind: "dir", branch: "", connector: "bot" })
    expect(actions(row)).toEqual(["rename", "pin", "copyId", "archive", "delete"])
    expect(treeMenuItems(row).at(-2)?.labelKey).toBe("tasks.menu.hideBot")
    expect(treeMenuItems(row).at(-1)?.labelKey).toBe("tasks.menu.deleteBot")
  })

  test("a project header offers New task, Field notes, then Remove project", () => {
    expect(actions(projectRow)).toEqual(["newTask", "fieldNotes", "forgetProject"])
  })

  test("a movable project adds Move to top / up / down; the topmost and bottommost drop the dead ones", () => {
    expect(actions(projectRow, { projectMovable: true })).toEqual([
      "newTask",
      "moveToTop",
      "moveProjectUp",
      "moveProjectDown",
      "fieldNotes",
      "forgetProject",
    ])
    expect(actions(projectRow, { projectMovable: true, projectFirst: true })).toEqual([
      "newTask",
      "moveProjectDown",
      "fieldNotes",
      "forgetProject",
    ])
    expect(actions(projectRow, { projectMovable: true, projectLast: true })).toEqual([
      "newTask",
      "moveToTop",
      "moveProjectUp",
      "fieldNotes",
      "forgetProject",
    ])
  })

  test("only a top-level local task is offered Move session to", () => {
    expect(actions(worktreeRow({ parentTaskId: "p1" as never }))).not.toContain("moveToProject")
  })

  test("a worktree row adds a session, then the task verbs", () => {
    expect(actions(worktreeRow())).toEqual([
      "newChat",
      "newShell",
      "continueEngine",
      "newTaskFromBranch",
      "rename",
      "pin",
      "reorder",
      "muteNotifications",
      "moveToProject",
      "copyId",
      "copyBranch",
      "copyPath",
      "openEditor",
      "renameBranch",
      "changeEngine",
      "syncBase",
      "land",
      "archive",
      "delete",
    ])
  })

  test("a merged session with nothing new since is not offered Land", () => {
    expect(actions(worktreeRow(), { settled: true })).not.toContain("land")
    expect(actions(worktreeRow(), { settled: true })).toContain("archive")
  })

  test("the mute entry reads Unmute while the task is muted", () => {
    const label = (notificationsMuted: boolean) =>
      treeMenuItems(worktreeRow(), { notificationsMuted }).find((item) => item.action === "muteNotifications")?.labelKey
    expect(label(false)).toBe("tasks.menu.muteNotifications")
    expect(label(true)).toBe("tasks.menu.unmuteNotifications")
  })

  test("New task from this branch reaches only a local single-repo managed branch", () => {
    const offered = (over: Partial<Task>) => actions(worktreeRow(over)).includes("newTaskFromBranch")
    expect(offered({})).toBe(true)
    expect(offered({ kind: "dir", branch: "", worktreePath: "/home/me/notes" })).toBe(false)
    expect(offered({ branch: "", worktreePath: "" })).toBe(false)
    expect(offered({ sharesWorkspaceOf: toTaskId("p1") })).toBe(false)
    expect(
      offered({ extraRepos: [{ repo: "/repos/api", branch: "feat/a", worktreePath: "/wt/a-api" }] as never }),
    ).toBe(false)
    expect(offered({ origin: { machineId: "laptop" } as never })).toBe(false)
  })

  test("a row with no stored branch is offered Copy path but not Copy branch", () => {
    const dirRow = worktreeRow({ kind: "dir", branch: "" })
    expect(actions(dirRow)).toContain("copyPath")
    expect(actions(dirRow)).not.toContain("copyBranch")
  })

  test("a task never entered (both fields still empty) is offered neither copy", () => {
    const lazy = worktreeRow({ branch: "", worktreePath: "" })
    expect(actions(lazy)).not.toContain("copyBranch")
    expect(actions(lazy)).not.toContain("copyPath")
    expect(actions(lazy)).toContain("copyId")
  })

  test("a dir row keeps every verb — pin and title-rename both work there", () => {
    const dirRow = worktreeRow({ kind: "dir", branch: "" })
    expect(actions(dirRow)).toContain("pin")
    expect(actions(dirRow)).toContain("rename")
  })

  const branchless = [
    ["dir", worktreeRow({ kind: "dir", branch: "" })],
    ["never-entered", worktreeRow({ branch: "" })],
  ] as const

  test.each(branchless)('Rename branch is withheld from a %s row, whose branch is ""', (_name, row) => {
    expect(actions(row)).not.toContain("renameBranch")
    expect(actions(row)).toContain("openEditor")
    expect(actions(row)).toContain("changeEngine")
  })

  test.each(branchless)("Land never reaches a %s row", (_name, row) => {
    expect(actions(row)).not.toContain("land")
  })

  test("a task with children offers Collapse, or Expand once folded; a leaf offers neither", () => {
    const parent = (collapsed: boolean): TreeRow => ({
      kind: "worktree",
      id: "a",
      task: task(),
      depth: 1,
      fold: { count: 2, collapsed, descendantIds: ["x", "y"] },
    })
    const label = (row: TreeRow) => treeMenuItems(row).find((item) => item.action === "toggleFold")?.labelKey
    expect(label(parent(false))).toBe("tasks.menu.collapseChildren")
    expect(label(parent(true))).toBe("tasks.menu.expandChildren")
    expect(actions(worktreeRow())).not.toContain("toggleFold")
  })

  test("Run again is offered only to a task that stored a brief", () => {
    expect(actions(worktreeRow())).not.toContain("runAgain")
    const withBrief = actions(worktreeRow({ prompt: "print the third line\n\nthen stop" }))
    const at = withBrief.indexOf("reorder")
    expect(withBrief.slice(at, at + 2)).toEqual(["reorder", "runAgain"])
  })

  test("an empty-string brief still counts — only an ABSENT one hides the entry", () => {
    expect(actions(worktreeRow({ prompt: "" }))).toContain("runAgain")
    expect(actions(worktreeRow({ hasPrompt: true }))).toContain("runAgain")
  })

  test("pin reads the task's own state", () => {
    const label = (row: TreeRow) => treeMenuItems(row).find((item) => item.action === "pin")?.labelKey
    expect(label(worktreeRow())).toBe("tasks.menu.pin")
    expect(label(worktreeRow({ pinned: true }))).toBe("tasks.menu.unpin")
  })

  test("delete is the only entry painted as destructive", () => {
    const danger = treeMenuItems(worktreeRow())
      .filter((item) => item.danger === true)
      .map((item) => item.action)
    expect(danger).toEqual(["delete"])
  })
})

describe("the failing-checks entries", () => {
  test.each<[string, TreeRow]>([
    ["no PR", worktreeRow()],
    ...(["none", "passing", "pending", "unknown"] as const).map((checkState): [string, TreeRow] => [
      `${checkState} checks`,
      worktreeRow({ prStatus: { provider: "github", lifecycle: "open", checkState } }),
    ]),
  ])("is absent with %s", (_name, row) => {
    expect(actions(row)).not.toContain("fixChecks")
    expect(actions(row)).not.toContain("rerunChecks")
  })

  test("appears just before Land when the checks are red", () => {
    const failing = { provider: "github", lifecycle: "open", checkState: "failing" } as const
    const rowActions = actions(worktreeRow({ prStatus: failing }))
    const ci = rowActions.indexOf("fixChecks")
    expect(ci).toBeGreaterThan(-1)
    expect(rowActions.slice(ci, ci + 3)).toEqual(["fixChecks", "rerunChecks", "syncBase"])
  })
})

describe("the resolve-conflicts entry", () => {
  test("appears between Sync with base and Land only while an operation is paused", () => {
    expect(actions(worktreeRow())).not.toContain("resolveConflicts")
    expect(actions(worktreeRow())).not.toContain("abortOperation")
    const rowActions = actions(worktreeRow(), { operationPaused: true })
    const at = rowActions.indexOf("syncBase")
    expect(rowActions.slice(at, at + 4)).toEqual(["syncBase", "resolveConflicts", "abortOperation", "land"])
  })
})

describe("the chord an entry advertises", () => {
  const everyItem = [
    ...treeMenuItems(projectRow),
    ...treeMenuItems(worktreeRow({ prStatus: { provider: "github", lifecycle: "open", checkState: "failing" } })),
  ]

  test("every declared bindingId is a real keymap row", () => {
    const dangling = everyItem
      .flatMap((item) => (item.bindingId ? [item.bindingId] : []))
      .filter((id) => findBinding(id) === undefined)

    expect(dangling).toEqual([])
  })

  test("the menu-only verbs stay menu-only", () => {
    const menuOnly = ["copyId", "copyTab", "copyBranch", "copyPath", "runAgain", "fieldNotes", "land"]
    const withId = everyItem.flatMap((item) => (item.bindingId ? [item.action] : []))
    expect(withId.filter((action) => menuOnly.includes(action))).toEqual([])
  })
})
