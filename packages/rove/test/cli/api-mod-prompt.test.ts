import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { withConnectorSources } from "@sma1lboy/rove-core/connectors/inbound-log.ts"
import type { Message } from "@sma1lboy/rove-core/types/engine.ts"
import { expect, it, vi } from "vitest"
import { FakeClient, recordingDelivery, stubRuntime, taskFixture } from "./api-handler-fixtures.ts"

it("attributes mod deliveries in history without claiming matching owner text", async ({ onTestFinished }) => {
  const root = mkdtempSync(join(tmpdir(), "rove-mod-prompt-"))
  onTestFinished(() => {
    vi.unstubAllEnvs()
    rmSync(root, { recursive: true, force: true })
  })
  vi.stubEnv("ROVE_HOME_DIR", root)
  vi.stubEnv("ROVE_TASK_ID", undefined)
  vi.stubEnv("ROVE_MOD_ID", "local.github-flow")
  vi.stubEnv("ROVE_MOD_ROOT", root)
  writeFileSync(
    join(root, "rove-mod.toml"),
    'id = "local.github-flow"\nname = "GitHub Flow"\nversion = "1.0.0"\nmin_rove_version = "0.9.0"\n',
  )
  const text = "Work on GitHub issue #3248\n\nKeep the line breaks."
  const file = join(root, "dispatch-3248.md")
  writeFileSync(file, text)
  const task = taskFixture({ id: "abc" })
  let dispatched = ""
  const client = new FakeClient({
    "task.create": () => ({ taskId: task.id, task }),
    "task.get": () => ({ task }),
    "task.setPrompt": () => ({}),
    "session.deliver": (payload) => {
      dispatched = (payload as { text: string }).text
      return { delivered: true }
    },
  })
  const { calls, deliver } = recordingDelivery()
  const ctx = { client, runtime: stubRuntime({ deliverPrompt: deliver }) }
  await invokeVerb("add", ["--repo", "/repo/x", "--prompt-file", file], ctx)
  const args = ["--task-id", "abc", "--prompt", text]
  await invokeVerb("send", args, ctx)
  await invokeVerb("dispatch", args, ctx)
  await invokeVerb("send", [...args, "--plain"], ctx)
  expect(calls[2]?.prompt).toBe(text)
  const user = (text: string): Message => ({
    role: "user",
    sessionId: "s",
    timestamp: "t",
    blocks: [{ type: "text", text }],
  })
  const history = withConnectorSources([user(calls[0]!.prompt), user(calls[1]!.prompt), user(dispatched), user(text)])
  for (const message of history.slice(0, 3)) {
    expect(message.via).toEqual({
      connector: "mod",
      modId: "local.github-flow",
      sender: "GitHub Flow",
      owner: false,
      text,
    })
  }
  expect(history[3]?.via).toBeUndefined()
})
