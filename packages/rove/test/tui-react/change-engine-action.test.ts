import { changeEngineAction, runningEngineOf } from "@/tui-react/workspace/actions/change-engine-action"
import { tabsByTask } from "@/tui-react/workspace/tabs/terminal-tabs-shared"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { describe, expect, test, vi } from "vitest"

const busy = Object.assign(new Error("a turn is running"), { code: "TASK_BUSY" })

function run(answer: "after-turn" | "now" | undefined, idle: () => Promise<"now"> = () => Promise.reject(busy)) {
  const calls: string[] = []
  const said: string[] = []
  const done = changeEngineAction({
    call: async (when) => {
      calls.push(when)
      return when === "idle" ? idle() : when
    },
    askWhen: async () => answer,
    pick: "Claude · opus",
    notifyInfo: (message, opts) => said.push(message, opts?.body ?? ""),
    notifyError: (message) => said.push(`error ${message}`),
    t: (key) => key,
  })
  return done.then(() => ({ calls, said }))
}

describe("changing a running engine", () => {
  test("an idle engine restarts without a question", async () => {
    const { calls, said } = await run(undefined, async () => "now")
    expect(calls).toEqual(["idle"])
    expect(said).toEqual(["Claude · opus", "tasks.changeEngine.applied.now"])
  })

  test.each(["after-turn", "now"] as const)("a busy engine does what the person picked: %s", async (when) => {
    const { calls, said } = await run(when)
    expect(calls).toEqual(["idle", when])
    expect(said).toEqual(["Claude · opus", `tasks.changeEngine.applied.${when}`])
  })

  test("a slow restart keeps saying so until it is done", async () => {
    vi.useFakeTimers()
    try {
      const { promise, resolve } = Promise.withResolvers<"now">()
      const said: string[] = []
      const done = changeEngineAction({
        call: () => promise,
        askWhen: async () => undefined,
        pick: "Claude · opus",
        notifyInfo: (_, opts) => said.push(`${opts?.key} ${opts?.silent ? "silent " : ""}${opts?.body}`),
        notifyError: () => {},
        t: (key) => key,
      })
      await vi.advanceTimersByTimeAsync(10_000)
      const applying = "change-engine silent tasks.changeEngine.applied.applying"
      expect(said).toEqual([applying, applying, applying])
      resolve("now")
      await done
      await vi.advanceTimersByTimeAsync(10_000)
      expect(said.slice(3)).toEqual(["change-engine tasks.changeEngine.applied.now"])
    } finally {
      vi.useRealTimers()
    }
  })

  test("walking away from the question changes nothing", async () => {
    expect(await run(undefined)).toEqual({ calls: ["idle"], said: [] })
  })

  test("a session nothing was said in yet still asks its engine to change", () => {
    const task = { id: "t-new", vendor: "claude", modelEffort: "medium" } as unknown as Task
    const tab = { kind: "engine", id: "tab-1", title: null, ordinal: 1, sessionId: "s-1", spawned: false } as const
    tabsByTask.set("t-new", { tabs: [tab], activeId: "tab-1", nextOrdinal: 2 })
    try {
      const deps = {} as Parameters<typeof runningEngineOf>[0]
      expect(runningEngineOf(deps, task)).toMatchObject({ vendor: "claude", modelEffort: "medium" })
    } finally {
      tabsByTask.delete("t-new")
    }
  })
})
