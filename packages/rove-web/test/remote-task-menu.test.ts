import { describe, expect, test } from "bun:test"
import type { TaskRow } from "rove-bridge/protocol"
import type { AppModel } from "../src/model.ts"

const g = globalThis as Record<string, unknown>
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: { language: "en-US", languages: ["en-US"], platform: "Linux", userAgent: "bun" },
})
g.window ??= globalThis
g.CSS ??= { supports: () => true }
const memory = new Map<string, string>()
g.localStorage ??= {
  getItem: (k: string) => memory.get(k) ?? null,
  setItem: (k: string, v: string) => void memory.set(k, v),
  removeItem: (k: string) => void memory.delete(k),
}
g.sessionStorage ??= g.localStorage
g.location ??= { hash: "", search: "", pathname: "/", origin: "http://localhost", href: "http://localhost/" }
const { taskMenu } = await import("../src/rail/row-actions.tsx")

const task = (extra: Partial<TaskRow> = {}): TaskRow =>
  ({
    id: "t1",
    title: "t1",
    label: "t1",
    repo: "/w/app",
    kind: "task",
    branch: "fix/x",
    ownsBranch: true,
    rank: 1,
    status: "in_progress",
    ...extra,
  }) as TaskRow
const model = {
  tasks: { get: () => ({ tasks: [] }) },
  remote: { get: () => [] },
  client: { request: async () => ({}) },
} as unknown as AppModel
const labels = (row: TaskRow) => taskMenu(model, row, null).map((item) => item.label)

describe("a task on another machine keeps its menu", () => {
  test("it drops only what this machine alone can do: rail order, engine pick, move to project, branch starts, a guest link", () => {
    const here = labels(task())
    const there = labels(task({ machine: { id: "mac", label: "mac" } }))
    const dropped = here.filter((label) => !there.includes(label))
    expect(dropped).toHaveLength(6)
    expect(there.filter((label) => !here.includes(label))).toEqual(["Push & open PR"])
  })
})

describe("an agent here with its code on another computer", () => {
  const linked = task({ kind: "dir", workspaceOn: "far" })

  test("fork works there; open in editor stays, says why not, and does nothing", () => {
    for (const row of [linked, task({ machine: { id: "far", label: "far" } })]) {
      const items = taskMenu(model, row, null)
      const off = items.filter((item) => item.unavailable)
      expect(items.find((item) => item.label === "Fork into a new worktree")?.run).toBeDefined()
      expect(off.map((item) => item.label)).toEqual(["Open in editor"])
      expect(off.every((item) => !item.run && item.unavailable?.includes("far"))).toBe(true)
    }
  })

  test("can sync and publish that code while the computer answers", () => {
    expect(labels(linked)).toContain("Push & open PR")
    expect(labels({ ...linked, ownsBranch: false })).not.toContain("Push & open PR")
    expect(labels({ ...linked, ownsBranch: false })).not.toContain("Fork into a new worktree")
  })
})

describe("new task from a host branch", () => {
  test("LayerFS rows cannot seed a host worktree", () => {
    expect(labels(task({ ownsBranch: false }))).not.toContain("New session from this branch")
    expect(labels(task({ ownsBranch: true }))).toContain("New session from this branch")
  })

  test("an older bridge without the capability cannot offer a host branch", () => {
    expect(labels(task({ ownsBranch: undefined }))).not.toContain("New session from this branch")
  })
})

describe("an archived task", () => {
  test("has no Reorder row: it is not in the rail", () => {
    expect(labels(task())).toContain("Reorder row")
    expect(labels(task({ archived: true }))).not.toContain("Reorder row")
  })
})

describe("a bot's row", () => {
  const bot = task({ kind: "dir", branch: "", connector: "bot", repo: "/home/.rove/bots/scout", pinned: true })

  test("offers only what a bot has, flat: a new conversation, its look, adding it to a group, keeping its purpose as a role, rename, pin, copy its id, hide it, and deleting the bot", () => {
    expect(labels(bot)).toEqual([
      "New conversation",
      "Change look",
      "Add to group",
      "Save as role…",
      "Rename",
      "Unpin",
      "Copy session ID",
      "Hide from sidebar",
      "Delete bot…",
    ])
    expect(taskMenu(model, bot, null).some((item) => item.children)).toBe(false)
  })

  test("a conversation has its own name, pin and archive, and nothing that needs a branch or a shell", () => {
    expect(labels(task({ connector: "bot-chat", parentTaskId: "bot", branch: "" }))).toEqual([
      "New conversation",
      "Rename",
      "Pin",
      "Copy session ID",
      "Archive",
      "Remove session",
    ])
  })

  test("Rove and a bot on another machine have no Save as role: there is no purpose of yours to read here", () => {
    expect(labels(task({ ...bot, repo: "/home/.rove/bots/rove" }))).not.toContain("Save as role…")
    expect(labels(task({ ...bot, machine: { id: "m", label: "m" } }))).not.toContain("Save as role…")
  })

  test("the keys of the session verbs it drops find nothing, and the delete key asks before deleting the bot", () => {
    const items = taskMenu(model, bot, null)
    const bindings = items.flatMap((item) => item.binding ?? [])
    expect(bindings).toEqual(["sidebar.rename", "sidebar.pin", "sidebar.delete"])
    expect(items.at(-1)).toMatchObject({ binding: "sidebar.delete", danger: true })
  })
})

test("asking a local bot drafts a session reference once on its engine tab without sending", async () => {
  const { draftKey, setDraft, getDraft } = await import("../src/terminal/composer/term-drafts.ts")
  const bot = task({ id: "scout", connector: "bot", label: "Scout" })
  const tasks = [
    bot,
    task({ id: "hidden", connector: "bot", archived: true }),
    task({ id: "remote", connector: "bot", machine: { id: "m", label: "m" } }),
  ]
  const selected: string[][] = []
  const app = {
    tasks: { get: () => ({ tasks }) },
    remote: { get: () => [] },
    tabs: { get: () => ({ scout: [{ id: "tab-2", kind: "engine" }] }) },
    select: (...args: string[]) => selected.push(args),
  } as unknown as AppModel
  const key = draftKey("scout", "tab-2")
  setDraft(key, "Keep this draft")
  const menu = taskMenu(app, task({ id: "source-123" }), null).find(
    (item) => item.label === "Ask a bot about this session",
  )
  expect(menu?.children?.map((item) => item.label)).toEqual(["Scout"])
  menu?.children?.[0]?.run?.()
  menu?.children?.[0]?.run?.()
  expect(selected[0]).toEqual(["scout", "tab-2"])
  expect(getDraft(key)).toStartWith("Keep this draft")
  expect(getDraft(key).split("source-123")).toHaveLength(2)
  setDraft(key, "")
})
