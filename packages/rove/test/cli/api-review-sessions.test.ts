import { assistantReply, reviewerCommand, visibleReview } from "@sma1lboy/rove-api/cli/api/review/review-sessions.ts"
import { engineLaunchArgv } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import type { Message } from "@sma1lboy/rove-core/types/engine.ts"
import { parseDecisions, parseReview } from "@sma1lboy/rove-core/verify/review-result.ts"
import { afterEach, expect, it, vi } from "vitest"
import { FakeClient } from "./api-handler-fixtures.ts"

const verb = vi.hoisted(() => vi.fn())
vi.mock("@sma1lboy/rove-api/cli/api/runtime/invoke.ts", async (original) => ({
  ...(await original<typeof import("@sma1lboy/rove-api/cli/api/runtime/invoke.ts")>()),
  runVerb: verb,
}))
afterEach(() => {
  vi.unstubAllGlobals()
  verb.mockReset()
})

const failure = {
  severity: "high",
  title: "lost data",
  file: "writer.ts",
  symbol_or_line: "write",
  mechanism: "missing flush",
  minimal_test: "write then exit",
  confidence: 0.9,
}
const rubric = [{ id: "a", category: "contract", criterion: "flush", evidence_files: ["writer.ts"], status: "PASS" }]

it("starts distinct child sessions and only keeps independently confirmed findings", async () => {
  vi.stubGlobal("Bun", { which: () => "/usr/bin/claude" })
  const sessions = new Map<string, string>()
  const client = new FakeClient({
    "task.spawn": (value) => {
      const task = value as { title: string; command: string; parentTaskId: string; prompt: string; worktree: boolean }
      expect(task.parentTaskId).toBe("author")
      expect(task.worktree).toBe(false)
      expect(task.command).toContain("Read,Grep,Glob")
      const taskId = task.title.split(" ")[0]
      sessions.set(taskId, task.prompt)
      return { taskId }
    },
    "task.rename": () => ({}),
  })
  verb.mockImplementation(async (name, { params }) => {
    const id = params["task-id"]
    if (name === "send") {
      expect(params.prompt).toBe(sessions.get(id))
      return { delivered: true }
    }
    expect(name).toBe("read-output")
    const marker = sessions.get(id)?.match(/RESULT-[\da-f-]+/)?.[0]
    const output =
      id === "Validate"
        ? {
            decisions: [
              { index: 1, confirmed: false, reason: "existing behavior" },
              { index: 2, confirmed: true, reason: "new branch" },
            ],
          }
        : {
            verdict: id === "Regression" ? "PASS" : "BLOCK",
            summary: "reviewed",
            rubric,
            findings: id === "Regression" ? [] : [{ ...failure, title: id }],
          }
    return {
      history: {
        messages: [{ role: "assistant", blocks: [{ type: "text", text: `${marker}\n${JSON.stringify(output)}` }] }],
      },
    }
  })
  const result = await visibleReview(
    { client, parent: "author", level: "L2", head: "deadbeef" },
    { cwd: process.cwd(), engine: "claude", prompt: "example" },
  )
  expect([...sessions.keys()]).toEqual(["Correctness", "Architecture", "Regression", "Validate"])
  expect(result.output.verdict).toBe("BLOCK")
  expect(result.output.findings.map((f) => f.title)).toEqual(["Architecture"])
  expect(result.sessions).toHaveLength(4)
  expect(result.decisions).toHaveLength(2)
})
it("refuses untrusted echoes, missing proof and partial or duplicate verdicts", () => {
  const messages: Message[] = [
    { sessionId: "s", timestamp: "2026-12-12", role: "user", blocks: [{ type: "text", text: "token {}" }] },
    { sessionId: "s", timestamp: "2026-12-12", role: "assistant", blocks: [{ type: "text", text: "old {}" }] },
  ]
  expect(assistantReply(messages, "token")).toBeUndefined()
  expect(() => parseReview({ verdict: "PASS", summary: "ok", findings: [], rubric: [] })).toThrow()
  expect(() => parseReview({ verdict: "BLOCK", summary: "bad", findings: [], rubric })).toThrow()
  const d = { index: 1, confirmed: true, reason: "repro" }
  expect(() => parseDecisions({ decisions: [d] }, 2)).toThrow()
  expect(() => parseDecisions({ decisions: [d, d] }, 2)).toThrow()
})

it.each(["codex", "claude"] as const)("keeps %s model and permission arguments on absolute paths", (engine) => {
  for (const dir of ["/usr/bin", "/opt/my tools"]) {
    const bin = `${dir}/${engine}`
    const command = reviewerCommand(bin, engine, "review-model")
    const argv = engineLaunchArgv({ vendor: engine, command, model: "review-model" })
    expect(argv[0]).toBe(bin)
    expect(argv.filter((x) => x === "review-model")).toHaveLength(1)
    expect(argv).toContain(engine === "codex" ? "read-only" : "dontAsk")
    expect(argv.some((x) => x.startsWith("--dangerously"))).toBe(false)
  }
})
