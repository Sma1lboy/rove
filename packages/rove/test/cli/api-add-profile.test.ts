import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { type ApiRuntime, invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { restoredTabLaunch } from "@sma1lboy/rove-api/cli/api/tabs/tab-respawn.ts"
import { kvStatePath } from "@sma1lboy/rove-core/env.ts"
import { coerceTask } from "@sma1lboy/rove-core/orchestrator/index/store-codec-rows.ts"
import { patchStateFile } from "@sma1lboy/rove-core/state/store.ts"
import { terminalTabsKey } from "@sma1lboy/rove-core/state/tabs-persistence.ts"
import { serializeTask } from "@sma1lboy/rove-daemon/daemon/tasks/serialize-task.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  FakeClient,
  expectApiError,
  openedTab,
  recordingDelivery,
  stubRuntime,
  taskFixture,
} from "./api-handler-fixtures.ts"

let roveHome: string

function writeState(state: Record<string, unknown>): void {
  const file = kvStatePath()
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(state))
}

beforeEach(() => {
  roveHome = fs.mkdtempSync(path.join(os.tmpdir(), "rove-api-profile-"))
  vi.stubEnv("ROVE_HOME_DIR", roveHome)
  vi.stubEnv("ROVE_TASK_ID", "")
  vi.stubEnv("ROVE_TAB_ID", "")
  writeState({
    engineProfiles: {
      work: {
        vendor: "claude",
        description: "Work Claude account",
        env: { ANTHROPIC_BASE_URL: "https://work.example" },
      },
      team: {
        vendor: "codex",
        description: "Team Codex account",
      },
    },
  })
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  fs.rmSync(roveHome, { recursive: true, force: true })
})

function createClient(): FakeClient {
  return new FakeClient({
    "task.create": (payload) => {
      const p = payload as { vendor?: string; command?: string; profile?: string }
      return {
        taskId: "t1",
        task: taskFixture({
          vendor: p.vendor ?? "claude",
          command: p.command,
          ...(p.profile ? { profile: p.profile } : {}),
        }),
      }
    },
  })
}

describe("add --profile", () => {
  it("validates and records profile on task.create and forwards it to the engine launch target", async () => {
    const client = createClient()
    let openedProfile: string | undefined
    const runtime = stubRuntime({
      openTab: async (c, target, kind) => {
        openedProfile = target.profile
        return openedTab(c, target, kind)
      },
    })
    const res = (await invokeVerb("add", ["--repo", "/repo/x", "--command", "claude", "--profile", "work", "--start"], {
      client,
      runtime,
    })) as { task: { profile?: string }; engine: { profile?: string } }

    expect(client.requests[0]?.name).toBe("task.create")
    expect(client.requests[0]?.payload).toMatchObject({ command: "claude", vendor: "claude", profile: "work" })
    expect(res.task.profile).toBe("work")
    expect(res.engine.profile).toBe("work")
    expect(openedProfile).toBe("work")
  })

  it("rejects an unknown profile with PROFILE_NOT_FOUND before creating anything", async () => {
    const client = createClient()
    await expectApiError(
      () =>
        invokeVerb("add", ["--repo", "/repo/x", "--command", "claude", "--profile", "missing", "--start"], {
          client,
          runtime: stubRuntime({ openTab: openedTab }),
        }),
      "PROFILE_NOT_FOUND",
      /not configured/,
    )
    expect(client.requests).toEqual([])
  })

  it("rejects a profile configured for another engine with PROFILE_VENDOR_MISMATCH", async () => {
    const client = createClient()
    await expectApiError(
      () =>
        invokeVerb("add", ["--repo", "/repo/x", "--command", "codex", "--profile", "work", "--start"], {
          client,
          runtime: stubRuntime({ openTab: openedTab }),
        }),
      "PROFILE_VENDOR_MISMATCH",
      /belongs to engine claude, not codex/,
    )
    expect(client.requests).toEqual([])
  })

  it("rejects unsafe profile names with BAD_FLAG before creating anything", async () => {
    const client = createClient()
    await expectApiError(
      () =>
        invokeVerb("add", ["--repo", "/repo/x", "--command", "claude", "--profile", "../escape", "--start"], {
          client,
          runtime: stubRuntime({ openTab: openedTab }),
        }),
      "BAD_FLAG",
      /not a valid profile name/,
    )
    expect(client.requests).toEqual([])
  })

  it("passes profile to every sibling in --count and rejects mixed --agents mismatch", async () => {
    const client = createClient()
    const runtime: ApiRuntime = { ...stubRuntime(), deliverPrompt: recordingDelivery().deliver }
    await invokeVerb(
      "add",
      ["--repo", "/repo/x", "--command", "claude", "--profile", "work", "--count", "2", "--prompt", "go"],
      { client, runtime },
    )
    const creates = client.requests.filter((r) => r.name === "task.create")
    expect(creates.map((c) => (c.payload as { profile?: string }).profile)).toEqual(["work", "work"])

    const mismatchClient = createClient()
    await expectApiError(
      () =>
        invokeVerb(
          "add",
          ["--repo", "/repo/x", "--agents", "claude:1,codex:1", "--profile", "work", "--prompt", "go"],
          { client: mismatchClient, runtime },
        ),
      "PROFILE_VENDOR_MISMATCH",
    )
    expect(mismatchClient.requests).toEqual([])
  })
})

describe("engine-list profiles", () => {
  it("lists configured profiles per engine and omits profiles when none exist", async () => {
    const { engines } = (await invokeVerb("engine-list", [], { client: null, runtime: stubRuntime() })) as {
      engines: Array<{ id: string; profiles?: Array<{ name: string; description?: string; dir?: string }> }>
    }

    const claude = engines.find((e) => e.id === "claude")
    const codex = engines.find((e) => e.id === "codex")
    const copilot = engines.find((e) => e.id === "copilot")

    expect(claude?.profiles).toEqual([
      {
        name: "work",
        description: "Work Claude account",
        dir: path.join(roveHome, ".rove", "profiles", "claude", "work"),
      },
    ])
    expect(codex?.profiles).toEqual([
      {
        name: "team",
        description: "Team Codex account",
        dir: path.join(roveHome, ".rove", "profiles", "codex", "team"),
      },
    ])
    expect(copilot).not.toHaveProperty("profiles")
  })
})

describe("task metadata persistence and revive continuity", () => {
  it("persists profile through coerceTask/serializeTask and re-injects profile env on restoredTabLaunch", async () => {
    const coerced = coerceTask({
      id: "task-prof-1",
      title: "work task",
      repo: "/repo/x",
      branch: "feat/x",
      worktreePath: "/wt/x",
      status: "in_progress",
      vendor: "claude",
      profile: "work",
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
    })
    expect(coerced?.profile).toBe("work")
    const serialized = serializeTask(coerced!)
    expect(serialized.profile).toBe("work")

    patchStateFile({
      [terminalTabsKey("task-prof-1")]: {
        activeId: "tab-1",
        tabs: [{ id: "tab-1", kind: "engine", title: null, spawned: true, sessionId: "sess-1" }],
      },
    })
    const relaunch = await restoredTabLaunch(
      {
        id: "task-prof-1",
        kind: "task",
        repo: "/repo/x",
        vendor: "claude",
        profile: serialized.profile,
      },
      "tab-1",
      "/wt/x",
      "/bin/zsh",
    )
    const script = relaunch?.command[2] as string
    expect(script).toContain(`CLAUDE_CONFIG_DIR='${path.join(roveHome, ".rove", "profiles", "claude", "work")}'`)
    expect(script).toContain("ANTHROPIC_BASE_URL='https://work.example'")
  })
})
