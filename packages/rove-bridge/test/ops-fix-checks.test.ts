import { describe, expect, test } from "bun:test"
import { engineInputTyped } from "@sma1lboy/rove-core/engine/screen/screen-input.ts"
import { hostedScreenRows } from "@sma1lboy/rove-core/engine/session/hosted-screen-readiness.ts"
import { engineKeyFor } from "../src/ops/tasks/input-typed.ts"
import { type TaskOpsDeps, taskOps } from "../src/ops/tasks/taskops.ts"
import { T, fakeApi } from "./task-ops-harness.ts"

const deps = (over: Partial<TaskOpsDeps> = {}) =>
  ({
    buildCIPrompt: async (wt, s) => `fix ${s.branch} in ${wt}: ${s.checks.map((c) => c.jobName).join(",")}`,
    inputTyped: async () => false,
    ...over,
  }) as TaskOpsDeps

async function run(op: string, args: Record<string, unknown>, replies: Record<string, unknown>) {
  const { api, calls } = fakeApi(replies)
  return { result: await taskOps(deps())[op]?.run(args, { api }), calls }
}

describe("task.fixChecks", () => {
  const task = { task: { worktreePath: "/wt", branch: "feat", prStatus: { number: 7 } } }
  const failing = { checks: [{ jobName: "lint", conclusion: "failure", url: "u", tail: "t" }], totalFailing: 1 }

  test("sends the rendered prompt to the engine as plain text on the asked tab", async () => {
    const { result, calls } = await run(
      "task.fixChecks",
      { taskId: T, tabId: "tab-2" },
      { "get-task": task, "pr.failingChecks": failing, "task.list": { tasks: [] } },
    )
    expect(result).toEqual({ outcome: "sent" })
    expect(calls.at(-1)).toEqual({
      verb: "send",
      argv: [`--task-id=${T}`, "--plain", "--prompt=fix feat in /wt: lint", "--tab=tab-2"],
    })
  })

  test("text left unsent in the engine's input keeps the prompt from being sent", async () => {
    const { api, calls } = fakeApi({ "get-task": task, "pr.failingChecks": failing, "task.list": { tasks: [] } })
    const fix = taskOps(deps({ inputTyped: async () => true }))["task.fixChecks"]
    await expect(fix?.run({ taskId: T }, { api })).rejects.toMatchObject({ code: "INPUT_TYPED" })
    expect(calls.some((c) => "verb" in c && c.verb === "send")).toBe(false)
  })

  test("the input that is read belongs to the session `send` would pick", () => {
    const session = (key: string, alive = true) => ({ key, alive, command: ["claude"] }) as never
    const own = [{ id: T, vendor: "claude" }] as never
    expect(engineKeyFor(own, [session(`${T}::tab-1`, false), session(`${T}::tab-2`)], T)).toBe(`${T}::tab-2`)
    const moved = [{ id: T, vendor: "claude", ptyAlias: { taskId: "old", tabId: "tab-3" } }] as never
    expect(engineKeyFor(moved, [session("old::tab-3"), session(`${T}::tab-1`)], T)).toBe("old::tab-3")
  })

  test("`gh` not answering and nothing red are different outcomes, and nothing is sent", async () => {
    const down = await run(
      "task.fixChecks",
      { taskId: T },
      { "get-task": task, "pr.failingChecks": { unavailable: { reason: "gh", detail: "gh: not logged in" } } },
    )
    expect(down.result).toEqual({ outcome: "unavailable", detail: "gh: not logged in" })
    const green = await run("task.fixChecks", { taskId: T }, { "get-task": task, "pr.failingChecks": { checks: [] } })
    expect(green.result).toEqual({ outcome: "none" })
    expect([...down.calls, ...green.calls].some((c) => "verb" in c && c.verb === "send")).toBe(false)
  })

  test("a task with no worktree is refused before any log is fetched", async () => {
    await expect(run("task.fixChecks", { taskId: T }, { "get-task": { task: {} } })).rejects.toMatchObject({
      code: "NO_WORKTREE",
    })
  })
})

describe("hosted screen", () => {
  const read = (input: string) =>
    hostedScreenRows(
      {
        request: async () => ({
          alive: true,
          offset: 0,
          cols: 40,
          rows: 6,
          data: Buffer.from(`hi\r\n${"─".repeat(40)}\r\n${input}\r\n${"─".repeat(40)}`).toString("base64"),
        }),
      } as never,
      "k",
    ).then((rows) => engineInputTyped("claude", rows ?? []))

  test("tells typed text from the engine's dim placeholder", async () => {
    expect(await read("\x1b[2m❯ \x1b[0mfix it")).toBe(true)
    expect(await read("❯ \r\n  second line")).toBe(true)
    expect(await read('\x1b[2m❯ Try "fix lint"\x1b[0m')).toBe(false)
  })
})
