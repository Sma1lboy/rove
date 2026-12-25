import { mergeTaskList } from "@sma1lboy/rove-core/machines/api-merge.ts"
import type { MachineEntry } from "@sma1lboy/rove-core/machines/registry.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { describe, expect, it } from "vitest"

const machine = (alias: string) => ({ alias }) as MachineEntry
const task = (id: string) => ({ id, kind: "task" }) as SerializedTask

describe("listing sessions across machines", () => {
  it("a machine that never answers is named, and its request is let go, instead of holding the list up", async () => {
    let hung: AbortSignal | undefined
    const rechecked: string[] = []
    const merged = await mergeTaskList(
      { tasks: [task("here")] },
      {
        machines: () => [machine("up"), machine("hung")],
        tasksOf: (entry, signal) => {
          if (entry.alias === "up") return Promise.resolve([task("there")])
          hung = signal
          return new Promise(() => {})
        },
        deadlineMs: 20,
        recheck: (alias) => rechecked.push(alias),
      },
    )

    expect(merged.tasks.map((t) => [t.id, t.origin?.machineId])).toEqual([
      ["here", "local"],
      ["there", "up"],
    ])
    expect(merged.unreachableMachines).toEqual(["hung"])
    expect(hung?.aborted).toBe(true)
    expect(rechecked).toEqual(["hung"])
  })
})
