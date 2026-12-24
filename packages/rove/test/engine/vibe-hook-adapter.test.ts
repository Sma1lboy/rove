import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { parse as parseToml } from "smol-toml"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ connectIfRunning: vi.fn(), request: vi.fn(), close: vi.fn() }))

vi.mock("@sma1lboy/rove-daemon/client/daemon-process.ts", () => ({ connectIfRunning: mocks.connectIfRunning }))

import { runHookSubcommand } from "@sma1lboy/rove-api/cli/hook-cmd.ts"
import { engineEntry } from "@sma1lboy/rove-core/engine/core/registry.ts"

const USER_HOOKS = `[[hooks]]
name = "superset-notify-post-agent-turn"
type = "post_agent"
command = 'notify.sh || true'
`

let home: string

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-vibe-hooks-"))
  mkdirSync(join(home, ".vibe"))
  vi.stubEnv("VIBE_HOME", join(home, ".vibe"))
  vi.stubEnv("ROVE_HOME_DIR", join(home, "rove"))
  vi.stubEnv("ROVE_TASK_ID", undefined)
  vi.stubEnv("ROVE_TAB_ID", undefined)
  mocks.connectIfRunning.mockReset().mockResolvedValue({ request: mocks.request, close: mocks.close })
  mocks.request.mockReset().mockResolvedValue({})
})

afterEach(() => {
  rmSync(home, { recursive: true, force: true })
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe("vibe hooks.toml: install → dispatcher → daemon → remove", () => {
  it("reports the main session's turn end, keeps the user's hooks, and removes only Rove's block", async () => {
    vi.stubGlobal("Bun", { which: () => "/usr/local/bin/rove" })
    const adapter = engineEntry("vibe").createHookAdapter()
    const file = adapter.globalSettingsPath()
    expect(file).toBe(join(home, ".vibe", "hooks.toml"))
    writeFileSync(file, USER_HOOKS)

    await adapter.installActivityHooks(file)
    await adapter.installActivityHooks(file)
    const hooks = parseToml(readFileSync(file, "utf8")).hooks as Record<string, string>[]
    expect(hooks.map((h) => [h.name, h.type, h.match])).toEqual([
      ["superset-notify-post-agent-turn", "post_agent", undefined],
      ["rove-turn-start", "pre_agent", "main"],
      ["rove-turn-complete", "post_agent", "main"],
    ])

    const postAgent = hooks.find((h) => h.type === "post_agent" && h.name?.startsWith("rove"))!.command!.split(" ")
    vi.stubGlobal("Bun", {
      which: () => "/usr/local/bin/rove",
      stdin: {
        text: () =>
          Promise.resolve(
            JSON.stringify({
              session_id: "9a6a311f-2dd8-852e-ead9-135fb071f612",
              cwd: "/repo/worktrees/vole",
              parent_session_id: null,
              hook_event_name: "post_agent",
              agent_name: "default",
            }),
          ),
      },
    })
    await runHookSubcommand(postAgent.slice(postAgent.indexOf("hook") + 1))
    expect(mocks.request).toHaveBeenCalledWith("engine.reportEvent", {
      cwd: "/repo/worktrees/vole",
      kind: "turn-complete",
      engine: "vibe",
      sessionId: "9a6a311f-2dd8-852e-ead9-135fb071f612",
    })

    await adapter.removeActivityHooks(file)
    expect(readFileSync(file, "utf8")).toBe(USER_HOOKS)
  })
})
