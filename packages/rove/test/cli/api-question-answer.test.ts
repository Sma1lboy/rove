import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname } from "node:path"
import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { headlessControlPath, headlessLivePath } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { FakeClient, stubRuntime, taskFixture } from "./api-handler-fixtures.ts"

const PATHS = ["t1", "tab-1"] as const
const card = (id: string, question = true) => ({
  id,
  title: `Which one (${id})?`,
  body: [],
  options: [
    { key: "a", label: "Now" },
    { key: "b", label: "Later" },
  ],
  ...(question ? { question } : {}),
})

const show = (ask: object | null, took: object[] = []) => {
  const path = headlessLivePath(...PATHS)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify({ pid: process.pid, engine: "claude", ask, took }))
}

const controls = (): Record<string, unknown>[] => {
  const path = headlessControlPath(...PATHS)
  const lines = existsSync(path) ? readFileSync(path, "utf8").trim().split("\n") : []
  return lines.map((line) => JSON.parse(line))
}

const call = (flags: string[], task = {}) =>
  invokeVerb("question-answer", ["--task-id", "t1", "--tab", "tab-1", ...flags], {
    client: new FakeClient({ "task.get": () => ({ task: taskFixture({ id: "t1", vendor: "claude", ...task }) }) }),
    runtime: stubRuntime(),
  })

const host = (then: object | null) => {
  const timer = setInterval(() => {
    const [got] = controls()
    if (!got) return
    clearInterval(timer)
    show(then, got.op === "message" ? [{ id: got.id }] : [])
  }, 5)
}

beforeEach(() => void vi.stubEnv("ROVE_HOME_DIR", mkdtempSync(`${tmpdir()}/rove-question-`)))
afterEach(() => void vi.unstubAllEnvs())

describe("question-answer in a session without a terminal screen", () => {
  it("shows the open question, answers it with an option and names the next one", async () => {
    show(card("q1"))
    expect(await call([])).toMatchObject({
      tabId: "tab-1",
      open: {
        id: "q1",
        question: "Which one (q1)?",
        options: [
          { key: "1", label: "Now" },
          { key: "2", label: "Later" },
        ],
      },
    })
    host(card("q2"))
    expect(await call(["--id", "q1", "--option", "2"])).toMatchObject({ answered: true, next: { id: "q2" } })
    expect(controls()).toEqual([{ op: "answer", id: "q1", key: "b" }])
  })

  it("answers in own words, for that question only", async () => {
    show(card("q1"))
    host(null)
    expect(await call(["--id", "q1", "--text", "Later,\nafter lunch"])).toMatchObject({ answered: true })
    expect(controls()).toMatchObject([{ op: "message", text: "Later,\nafter lunch", own: true, ask: "q1" }])
  })

  it("refuses approvals, other questions, no question, a wrong option and an archived session, and sends nothing", async () => {
    const refusal = async (code: string, flags: string[], task = {}) =>
      expect(call(flags, task)).rejects.toMatchObject({ code })
    show(card("p1", false))
    await refusal("NOT_A_QUESTION", [])
    await refusal("NOT_A_QUESTION", ["--id", "p1", "--option", "1"])
    await refusal("NOT_A_QUESTION", ["--id", "p1", "--text", "yes"])
    show(card("q2"))
    await refusal("QUESTION_CHANGED", ["--id", "q1", "--option", "1"])
    await refusal("BAD_OPTION", ["--id", "q2", "--option", "3"])
    await refusal("BAD_OPTION", ["--id", "q2", "--option", "1,2"])
    await refusal("MISSING_FLAG", ["--option", "1"])
    await refusal("TASK_ARCHIVED", ["--id", "q2", "--option", "1"], { archived: true })
    show(null)
    await refusal("NO_QUESTION", ["--id", "q2", "--option", "1"])
    expect(controls()).toEqual([])
  })
})
