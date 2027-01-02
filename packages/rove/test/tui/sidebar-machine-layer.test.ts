import { sidebarProjectKey } from "@sma1lboy/rove-client/sidebar/groups.ts"
import { type Task, toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { describe, expect, it } from "vitest"
import {
  type MachineLayerEntry,
  applyMachineLayer,
  remoteRowCaption,
} from "../../src/tui/panes/sidebar/machine-layer.ts"
import { buildSidebarGroups } from "../../src/tui/panes/sidebar/project-groups.ts"
import { type TreeRow, buildTreeRows, filterTreeRows, projectKeysOf } from "../../src/tui/panes/sidebar/tree-core.ts"

function task(over: Omit<Partial<Task>, "id"> & { id: string; repo: string }): Task {
  return {
    title: "t",
    branch: "",
    worktreePath: over.repo,
    kind: "dir",
    status: "active",
    pinned: false,
    createdAt: "2026-09-09T00:00:00Z",
    updatedAt: "2026-09-09T00:00:00Z",
    ...over,
    id: toTaskId(over.id),
  } as Task
}

const NO_TABS = new Map<string, never[]>()
const ROVE_ID = "github.com/sma1lboy/rove"
const MAC = { machineId: "mac", hostLabel: "mac-mini" }
const MAC_ONLINE: MachineLayerEntry = { alias: "mac", hostLabel: "mac-mini", state: "online", version: "0.9.259" }

function mergedTasks(macOrigin: Task["origin"] = MAC): Task[] {
  return [
    task({ id: "local-checkout", repo: "/i/rove", repoId: ROVE_ID }),
    task({ id: "local-task", kind: "task", repo: "/i/rove", branch: "feat/here", repoId: ROVE_ID }),
    task({ id: "mac-checkout", repo: "/Users/n/rove", repoId: ROVE_ID, origin: macOrigin }),
    task({
      id: "mac-task",
      kind: "task",
      repo: "/Users/n/rove",
      branch: "feat/there",
      repoId: ROVE_ID,
      origin: macOrigin,
    }),
  ]
}

const worktrees = (rows: readonly TreeRow[]) =>
  rows.flatMap((row) => (row.kind === "worktree" ? [{ id: String(row.task.id), remote: row.remote }] : []))

describe("applyMachineLayer", () => {
  it("returns the SAME array when no machine is registered", () => {
    const rows = buildTreeRows({
      tasks: [task({ id: "01ARZ3NDEKTSV4RRFFQ69G5FAV", repo: "/i/rove" })],
      tabsByTask: NO_TABS,
    })
    expect(applyMachineLayer(rows, [])).toBe(rows)
  })

  it("merges one repo across local + mac into ONE header, both machines' tasks under it", () => {
    const rows = applyMachineLayer(buildTreeRows({ tasks: mergedTasks(), tabsByTask: NO_TABS }), [MAC_ONLINE])
    const projects = rows.filter((row) => row.kind === "project")
    expect(projects).toEqual([
      expect.objectContaining({ label: "rove", id: sidebarProjectKey("/i/rove"), machineId: "local", depth: 0 }),
    ])
    expect(rows.every((row) => row.kind === "project" || row.depth === 1)).toBe(true)
    expect(worktrees(rows)).toEqual([
      { id: "local-checkout", remote: undefined },
      { id: "local-task", remote: undefined },
      { id: "mac-checkout", remote: { host: "mac-mini", state: "online", version: "0.9.259" } },
      { id: "mac-task", remote: { host: "mac-mini", state: "online", version: "0.9.259" } },
    ])
  })

  it("keeps an offline machine's rows, marked offline, instead of dropping them", () => {
    const tasks = mergedTasks({ ...MAC, stale: true })
    const rows = applyMachineLayer(buildTreeRows({ tasks, tabsByTask: NO_TABS }), [
      { alias: "mac", hostLabel: "mac-mini", state: "offline" },
    ])
    expect(worktrees(rows).filter((row) => row.remote)).toEqual([
      { id: "mac-checkout", remote: { host: "mac-mini", state: "offline" } },
      { id: "mac-task", remote: { host: "mac-mini", state: "offline" } },
    ])
  })

  it("a repo checked out ONLY on another machine is still a normal header", () => {
    const tasks = [
      task({ id: "here", repo: "/i/api" }),
      task({ id: "there", repo: "/Users/n/rove", repoId: ROVE_ID, origin: MAC }),
    ]
    const rows = applyMachineLayer(buildTreeRows({ tasks, tabsByTask: NO_TABS }), [MAC_ONLINE])
    expect(rows.filter((row) => row.kind === "project").map((row) => [row.label, row.depth])).toEqual([
      ["api", 0],
      ["rove", 0],
    ])
  })

  it("drops rows of a machine that is no longer registered, and the header they leave empty", () => {
    const tasks = [
      task({
        id: "01ARZ3NDEKTSV4RRFFQ69G5FAW",
        repo: "/i/rove",
        origin: { machineId: "gone", hostLabel: "gone" },
      }),
    ]
    const rows: readonly TreeRow[] = applyMachineLayer(buildTreeRows({ tasks, tabsByTask: NO_TABS }), [MAC_ONLINE])
    expect(rows).toHaveLength(0)
  })

  it("marks a task here whose workspace is on the mac, and keeps it when that machine is gone", () => {
    const tasks = [
      task({ id: "plain", repo: "/i/rove" }),
      task({ id: "linked", repo: "/i/rove", workspace: { backend: "remote", machine: "mac", path: "/Users/n/rove" } }),
    ]
    const rows = buildTreeRows({ tasks, tabsByTask: NO_TABS })
    expect(worktrees(applyMachineLayer(rows, [MAC_ONLINE]))).toEqual([
      { id: "plain", remote: undefined },
      { id: "linked", remote: { host: "mac-mini", state: "online", version: "0.9.259" } },
    ])
    expect(worktrees(applyMachineLayer(rows, [{ ...MAC_ONLINE, alias: "deck" }])).map((row) => row.id)).toEqual([
      "plain",
      "linked",
    ])
  })

  it("search keeps a matching mac task under the merged header", () => {
    const rows = buildTreeRows({ tasks: mergedTasks(), tabsByTask: NO_TABS })
    const hit = applyMachineLayer(filterTreeRows(rows, "feat/the"), [MAC_ONLINE])
    expect(hit.map((row) => row.kind)).toEqual(["project", "worktree"])
    expect(worktrees(hit)).toEqual([{ id: "mac-task", remote: expect.objectContaining({ host: "mac-mini" }) }])
  })
})

describe("merged projects", () => {
  it("labels DIFFERENT repos sharing a basename by owner/name, never host:", () => {
    const tasks = [
      task({ id: "a", repo: "/i/rove", repoId: "github.com/sma1lboy/rove" }),
      task({ id: "b", repo: "/Users/n/rove", repoId: "github.com/someone/rove", origin: MAC }),
    ]
    const groups = buildSidebarGroups({ tasks, tabsByTask: NO_TABS })
    expect(groups.map((group) => group.label)).toEqual(["sma1lboy/rove", "someone/rove"])
  })

  it("labels the same repo on two machines by its bare basename", () => {
    const groups = buildSidebarGroups({ tasks: mergedTasks(), tabsByTask: NO_TABS })
    expect(groups.map((group) => group.label)).toEqual(["rove"])
  })

  it("project actions pick the local checkout when the repo exists here", () => {
    const tasks = [...mergedTasks().slice(2), ...mergedTasks().slice(0, 2)]
    const [group] = buildSidebarGroups({ tasks, tabsByTask: NO_TABS })
    expect(group).toMatchObject({ repo: "/i/rove", machineId: "local", key: sidebarProjectKey("/i/rove") })
    expect(projectKeysOf(tasks)).toEqual([sidebarProjectKey("/i/rove")])
  })

  it("project actions pick the first machine's checkout when the repo is not here", () => {
    const tasks = [
      task({ id: "mac-checkout", repo: "/Users/n/rove", repoId: ROVE_ID, origin: MAC }),
      task({ id: "vps-checkout", repo: "/srv/rove", repoId: ROVE_ID, origin: { machineId: "vps", hostLabel: "vps" } }),
    ]
    const [group] = buildSidebarGroups({ tasks, tabsByTask: NO_TABS })
    expect(group).toMatchObject({ repo: "/Users/n/rove", machineId: "mac" })
    expect(group?.tasks.map((t) => String(t.id))).toEqual(["mac-checkout", "vps-checkout"])
  })

  it("keeps per-machine projects apart when no repoId is known", () => {
    const tasks = [task({ id: "a", repo: "/i/rove" }), task({ id: "b", repo: "/i/rove", origin: MAC })]
    const groups = buildSidebarGroups({ tasks, tabsByTask: NO_TABS })
    expect(groups.map((group) => [group.label, group.machineId])).toEqual([
      ["rove", "local"],
      ["rove", "mac"],
    ])
  })
})

describe("remoteRowCaption", () => {
  const t = (key: string, params?: Record<string, string | number>) =>
    key === "tasks.machine.runsOn" ? `on ${params?.host}` : (key.split(".").at(-1) ?? key)

  it("names the version when online and the state otherwise", () => {
    expect(remoteRowCaption({ host: "mac-mini", state: "online", version: "0.9.185" }, t)).toBe(
      "on mac-mini · v0.9.185",
    )
    expect(remoteRowCaption({ host: "mac-mini", state: "offline" }, t)).toBe("on mac-mini · offline")
    expect(remoteRowCaption({ host: "old", state: "mismatch", version: "0.9.100" }, t)).toBe("on old · mismatch")
  })
})

it("bots of another computer are listed only when asked for; their sessions always are", () => {
  const tasks = [
    task({ id: "my-bot", repo: "/h/bots/rove", connector: "bot" }),
    task({ id: "mac-bot", repo: "/Users/n/bots/rove", connector: "bot", origin: MAC }),
    task({ id: "mac-work", repo: "/Users/n/rove", parentTaskId: toTaskId("mac-bot"), origin: MAC }),
  ]
  const ids = (farBots?: boolean) =>
    worktrees(applyMachineLayer(buildTreeRows({ tasks, tabsByTask: NO_TABS, farBots }), [MAC_ONLINE])).map((r) => r.id)
  expect(ids().sort()).toEqual(["mac-work", "my-bot"])
  expect(ids(true).sort()).toEqual(["mac-bot", "mac-work", "my-bot"])
})
