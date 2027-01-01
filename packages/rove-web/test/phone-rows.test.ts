import { describe, expect, test } from "bun:test"
import type { TaskRow } from "rove-bridge/protocol"
import { morePages, sessionLine2 } from "../src/rail/phone-rows.ts"
import { routineLook, routineNeedsYou } from "../src/routines/routines-data.ts"

const pane = { plugin: "examples.counter-mod", id: "counter", title: "Counter", tree: { type: "text", text: "" } }

describe("a phone session row's second line", () => {
  const NAMED = { id: "01MB6WNN000000000000XNN7M9", title: "售罄菜品标记", label: "售罄菜品标记" }
  test("names the branch and how far it is behind its base", () => {
    const task = { ...NAMED, branch: "web/phone-rows", changes: { added: 3, deleted: 1, ahead: 2, behind: 126 } }
    expect(sessionLine2(task)).toEqual({ branch: "web/phone-rows", behind: "↓126" })
  })

  test.each(["task-xnn7m9", "task-xnn7m9-2", "feat/task-xnn7m9", "32", "10-30-21-00", "new-task-3", ""])(
    "is empty for %j, a name nobody chose, and so is its count",
    (branch) => {
      const changes = { added: 3, deleted: 1, behind: 6 }
      expect(sessionLine2({ ...NAMED, branch, changes })).toEqual({ branch: "", behind: null })
    },
  )

  test.each<[string, TaskRow["changes"]]>([
    ["nothing was collected", undefined],
    ["git could not be read", { unreadable: true }],
    ["the branch is up to date", { added: 0, deleted: 0, behind: 0 }],
  ])("shows no count when %s", (_, changes) => {
    expect(sessionLine2({ ...NAMED, branch: "main", changes }).behind).toBeNull()
  })
})

describe("the phone's More list", () => {
  const link = (id: string) => ({ id, label: id, icon: "apps" as const, onOpen: () => {} })
  test("leaves out Bots and the per-mod links, and lists each open mod pane by name before Mods", () => {
    const opened: string[] = []
    const links = morePages(
      ["bots", "kanban", "routines", "connectors", "mod:examples.counter-mod", "mods"].map(link),
      [pane as never],
      (key) => opened.push(key),
    )
    expect(links.map((entry) => entry.id)).toEqual([
      "kanban",
      "routines",
      "connectors",
      "pane:examples.counter-mod/counter",
      "mods",
    ])
    links[3]?.onOpen()
    expect(opened).toEqual(["examples.counter-mod/counter"])
  })
})

describe("the More tab's routine count", () => {
  test("counts a routine whose last run failed, not one that finished, never ran, or was paused by the person", () => {
    const reply = { lastRunStatus: { broke: "dispatch_failed", fine: "dispatched", off: "dispatch_failed" } } as const
    const rows = ["broke", "fine", "new", "off"].map((id) => ({ id, enabled: id !== "off" }))
    expect(rows.filter((row) => routineNeedsYou(reply, row)).map((row) => row.id)).toEqual(["broke"])
    expect(routineNeedsYou(null, { id: "broke", enabled: true })).toBe(false)
  })
})

describe("a phone routine row's status dots", () => {
  test.each<[string, Parameters<typeof routineLook>[0], boolean, ReturnType<typeof routineLook>]>([
    ["a run that worked", "ran", true, "done"],
    ["a failed command", "script_failed", true, "error"],
    ["a failure on a routine the person paused", "dispatch_failed", false, "idle"],
    ["an engine that is not there", "skipped_unavailable", true, "waiting"],
    ["a tick that was refused", "skipped_blocked", true, "idle"],
    ["a paused routine whose last run worked", "ran", false, "idle"],
    ["a routine that never ran", undefined, true, "idle"],
  ])("draw %s", (_, status, enabled, look) => {
    expect(routineLook(status, enabled)).toBe(look)
  })
})
