import { spawn } from "node:child_process"
import { once } from "node:events"
import { mkdirSync, mkdtempSync, openSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { commandsRunning } from "@sma1lboy/rove-core/engine/session/background-running.ts"
import { afterEach, expect, it, vi } from "vitest"

const root = realpathSync(mkdtempSync(join(tmpdir(), "rove-bg-running-")))
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(root, { recursive: true, force: true })
})

it("sees a command started from any tab for as long as a process holds its output", async () => {
  vi.stubEnv("CLAUDE_CONFIG_DIR", root)
  const project = join(root, "projects", "-work")
  mkdirSync(project, { recursive: true })
  const output = join(root, "b1.output")
  const at = { sessionId: "s2", timestamp: "2026-01-01T00:00:00.000Z" }
  const use = { type: "tool_use", id: "c1", name: "Bash", input: { command: "bun dev", run_in_background: true } }
  const said = `Command running in background with ID: b1. Output is being written to: ${output}. You will be notified.`
  const records = [
    { ...at, type: "assistant", uuid: "a", message: { role: "assistant", content: [use] } },
    {
      ...at,
      type: "user",
      uuid: "b",
      message: { role: "user", content: [{ type: "tool_result", tool_use_id: "c1", content: said }] },
    },
  ]
  writeFileSync(join(project, "s1.jsonl"), "")
  writeFileSync(join(project, "s2.jsonl"), records.map((record) => JSON.stringify(record)).join("\n"))
  const task = { worktreePath: "/work", vendor: "claude" as const }
  const first = { id: "tab-1", sessionId: "s1" }
  const second = { id: "tab-2", sessionId: "s2" }
  const holder = spawn("sleep", ["30"], { stdio: ["ignore", openSync(output, "w"), "ignore"] })
  await once(holder, "spawn")
  const held = [await commandsRunning(task, [first]), await commandsRunning(task, [first, second])]
  holder.kill()
  await once(holder, "exit")
  expect(held).toEqual([false, true])
  expect(await commandsRunning({ ...task, vendor: "opencode" }, [first])).toBe("unknown")
})
