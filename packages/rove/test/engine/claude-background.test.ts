import { claudeBackgroundCommands } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/background.ts"
import { parseJsonl } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/history.ts"
import { describe, expect, it } from "vitest"

const OUT = (id: string) => `/private/tmp/claude-501/-work-app/s1/tasks/${id}.output`
const at = (s: number) => `2026-01-01T00:00:${String(s).padStart(2, "0")}.000Z`

const start = (s: number, call: string, id: string, command: string) => [
  {
    type: "assistant",
    timestamp: at(s),
    message: {
      role: "assistant",
      content: [{ type: "tool_use", id: call, name: "Bash", input: { command, run_in_background: true } }],
    },
  },
  {
    type: "user",
    timestamp: at(s + 1),
    message: {
      role: "user",
      content: [
        {
          type: "tool_result",
          tool_use_id: call,
          content: `Command running in background with ID: ${id}. Output is being written to: ${OUT(id)}. You will be notified when it completes.`,
        },
      ],
    },
  },
]

const note = (s: number, id: string, status: string, summary: string) => ({
  type: "user",
  timestamp: at(s),
  message: {
    role: "user",
    content: `<task-notification>\n<task-id>${id}</task-id>\n<output-file>${OUT(id)}</output-file>\n<status>${status}</status>\n<summary>${summary}</summary>\n</task-notification>`,
  },
})

const read = (records: unknown[]) =>
  claudeBackgroundCommands(parseJsonl(records.map((r) => JSON.stringify(r)).join("\n"), "s1"))

describe("claudeBackgroundCommands", () => {
  it("reads a background Bash call as running, with the engine's output file", () => {
    expect(read(start(1, "c1", "b1", "bun dev"))).toEqual([
      { id: "b1", command: "bun dev", outputPath: OUT("b1"), startedAt: at(2), status: "running" },
    ])
  })

  it("ends a command on its notification, with the exit code", () => {
    const cmds = read([
      ...start(1, "c1", "b1", "bun test"),
      ...start(3, "c2", "b2", "bun dev"),
      note(10, "b1", "completed", 'Background command "x" completed (exit code 0)'),
      note(11, "b2", "failed", 'Background command "y" failed with exit code 143'),
    ])
    expect(cmds.map((c) => [c.id, c.status, c.exitCode, c.endedAt])).toEqual([
      ["b1", "completed", 0, at(10)],
      ["b2", "failed", 143, at(11)],
    ])
  })

  it("ends a command the engine stopped itself, which sends no notification", () => {
    const cmds = read([
      ...start(1, "c1", "b1", "bun dev"),
      {
        type: "assistant",
        timestamp: at(5),
        message: {
          role: "assistant",
          content: [{ type: "tool_use", id: "c9", name: "TaskStop", input: { task_id: "b1" } }],
        },
      },
      {
        type: "user",
        timestamp: at(6),
        message: {
          role: "user",
          content: [{ type: "tool_result", tool_use_id: "c9", content: "Successfully stopped task: b1" }],
        },
      },
    ])
    expect(cmds.map((c) => [c.status, c.endedAt])).toEqual([["stopped", at(6)]])
  })

  it("ignores a foreground Bash call", () => {
    expect(
      read([
        {
          type: "assistant",
          timestamp: at(1),
          message: {
            role: "assistant",
            content: [{ type: "tool_use", id: "c1", name: "Bash", input: { command: "ls" } }],
          },
        },
        {
          type: "user",
          timestamp: at(2),
          message: { role: "user", content: [{ type: "tool_result", tool_use_id: "c1", content: "a\nb" }] },
        },
      ]),
    ).toEqual([])
  })
})
