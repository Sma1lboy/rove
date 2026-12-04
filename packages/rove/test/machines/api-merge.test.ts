import { mergeTaskList } from "@sma1lboy/rove-core/machines/api-merge.ts"
import type { MachineEntry } from "@sma1lboy/rove-core/machines/registry.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/protocol"
import { describe, expect, it } from "vitest"

const machine = (alias: string) => ({ alias }) as MachineEntry
const task = (id: string) => ({ id, kind: "task" }) as SerializedTask

describe("listing sessions across machines", () => {
  it("a machine that never answers is named instead of holding the list up", async () => {
    const merged = await mergeTaskList(
      { tasks: [task("here")] },
      {
        machines: () => [machine("up"), machine("hung")],
        tasksOf: (entry) => (entry.alias === "up" ? Promise.resolve([task("there")]) : new Promise(() => {})),
        deadlineMs: 20,
      },
    )

    expect(merged.tasks.map((t) => [t.id, t.origin?.machineId])).toEqual([
      ["here", "local"],
      ["there", "up"],
    ])
    expect(merged.unreachableMachines).toEqual(["hung"])
  })
})
