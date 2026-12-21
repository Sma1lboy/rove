import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  OpencodeFamilyHookAdapter,
  opencodeFamilyConfigDir,
  opencodeFamilyPluginPath,
  opencodeTakesDefinition,
} from "@sma1lboy/rove-core/engine/adapters/opencode-local/hook-adapter.ts"
import { renderOpencodePluginSource } from "@sma1lboy/rove-core/engine/adapters/opencode-local/plugin-source.ts"
import {
  type TaskActivityState,
  isEngineActivityKind,
  reduceActivity,
} from "@sma1lboy/rove-core/engine/hooks/hook-events.ts"
import { ROVE_HOOK_VERSION } from "@sma1lboy/rove-core/engine/hooks/json-hooks.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const INVOCATION = ["rove"]

interface SpawnCall {
  readonly command: string
  readonly args: readonly string[]
}

interface Hooks {
  "chat.message"(input: { sessionID?: string }): Promise<void>
  event(input: { event: unknown }): Promise<void>
}

async function loadPlugin(
  vendor: "opencode" | "kilo",
  input: Record<string, unknown>,
): Promise<{ hooks: Hooks; spawns: SpawnCall[] }> {
  const source = renderOpencodePluginSource({ vendor, invocation: INVOCATION })
  const body = source
    .replace(/^import \{ spawn \} from "node:child_process"$/m, "")
    .replace(/^export const RoveAgentState/m, "const RoveAgentState")
  const spawns: SpawnCall[] = []
  const spawn = (command: string, args: string[]) => {
    spawns.push({ command, args })
    return { on: () => {} }
  }
  const factory = new Function("spawn", `${body}\nreturn RoveAgentState`)(spawn) as (
    i: Record<string, unknown>,
  ) => Promise<Hooks>
  return { hooks: await factory(input), spawns }
}

interface Definition {
  id: string
  server: unknown
  setup(ctx: unknown): (() => void) | undefined
}

function loadDefinition(): { definition: Definition; spawns: SpawnCall[] } {
  const source = renderOpencodePluginSource({ vendor: "opencode", invocation: INVOCATION, module: "definition" })
  const body = source
    .replace(/^import \{ spawn \} from "node:child_process"$/m, "")
    .replace(/^export default /m, "return ")
  const spawns: SpawnCall[] = []
  const spawn = (command: string, args: string[]) => {
    spawns.push({ command, args })
    return { on: () => {} }
  }
  return { definition: new Function("spawn", body)(spawn) as Definition, spawns }
}

function payloadOf(call: SpawnCall): Record<string, unknown> {
  const flag = call.args.indexOf("--payload")
  return JSON.parse(call.args[flag + 1] as string) as Record<string, unknown>
}

function verbOf(call: SpawnCall): string {
  return call.args[call.args.indexOf("hook") + 1] as string
}

const INPUT = { directory: "/repo/worktree", worktree: "/repo" }

describe("generated opencode plugin behaviour", () => {
  it("reports a user message as a started turn, carrying cwd and session id", async () => {
    const { hooks, spawns } = await loadPlugin("opencode", INPUT)
    await hooks["chat.message"]({ sessionID: "s1" })
    expect(spawns).toHaveLength(1)
    expect(spawns[0].command).toBe("rove")
    expect(verbOf(spawns[0])).toBe("turn-start")
    expect(spawns[0].args).toContain("--engine")
    expect(spawns[0].args).toContain("opencode")
    expect(spawns[0].args[spawns[0].args.indexOf("--hook-version") + 1]).toBe(String(ROVE_HOOK_VERSION))
    expect(payloadOf(spawns[0])).toEqual({ cwd: "/repo/worktree", session_id: "s1" })
  })

  it("falls back to the worktree when no directory is supplied", async () => {
    const { hooks, spawns } = await loadPlugin("opencode", { worktree: "/repo" })
    await hooks["chat.message"]({ sessionID: "s1" })
    expect(payloadOf(spawns[0]).cwd).toBe("/repo")
  })

  it("maps each lifecycle event to its verb", async () => {
    const { hooks, spawns } = await loadPlugin("opencode", INPUT)
    const fire = (type: string, properties: Record<string, unknown> = { sessionID: "s1" }) =>
      hooks.event({ event: { type, properties } })

    await fire("session.created")
    await fire("permission.asked")
    await fire("question.asked")
    await fire("permission.replied")
    await fire("session.idle")
    await fire("session.compacted")
    await fire("session.error", {
      sessionID: "s1",
      error: { name: "APIError", data: { message: "429 rate limit exceeded", statusCode: 429 } },
    })

    expect(spawns.map(verbOf)).toEqual([
      "session-start",
      "awaiting-input",
      "awaiting-input",
      "turn-start",
      "turn-complete",
      "post-compact",
      "turn-failed",
    ])
    expect(payloadOf(spawns[1]).waiting).toBe("permission")
    expect(payloadOf(spawns[2]).waiting).toBe("input")
    expect(payloadOf(spawns[6]).error_message).toBe("429 rate limit exceeded")
  })

  it("reads the session status object as well as the bare string", async () => {
    const { hooks, spawns } = await loadPlugin("opencode", INPUT)
    await hooks.event({ event: { type: "session.status", properties: { sessionID: "s1", status: "Streaming" } } })
    await hooks.event({ event: { type: "session.status", properties: { sessionID: "s1", status: { type: "idle" } } } })
    await hooks.event({ event: { type: "session.status", properties: { sessionID: "s1", status: "who-knows" } } })
    expect(spawns.map(verbOf)).toEqual(["turn-start", "turn-complete"])
  })

  describe.each(["opencode", "kilo"] as const)("%s session.created", (vendor) => {
    it("reports the root session's identity from info.id", async () => {
      const { hooks, spawns } = await loadPlugin(vendor, INPUT)
      await hooks.event({ event: { type: "session.created", properties: { info: { id: "root" } } } })
      expect(spawns.map(verbOf)).toEqual(["session-start"])
      expect(payloadOf(spawns[0]).session_id).toBe("root")
    })

    it("stays silent for a child session", async () => {
      const { hooks, spawns } = await loadPlugin(vendor, INPUT)
      await hooks.event({ event: { type: "session.created", properties: { info: { id: "child", parentID: "root" } } } })
      await hooks.event({ event: { type: "session.idle", properties: { sessionID: "child" } } })
      expect(spawns).toHaveLength(0)
    })
  })

  describe.each(["opencode", "kilo"] as const)("%s lifecycle regressions", (vendor) => {
    it.each(["session.updated", "session.status"])("preserves turn completion across %s", async (type) => {
      const { hooks, spawns } = await loadPlugin(vendor, INPUT)
      await hooks["chat.message"]({ sessionID: "s1" })
      await hooks.event({
        event: { type, properties: { sessionID: "s1", info: { id: "s1" }, status: { type: "unknown" } } },
      })
      await hooks.event({ event: { type: "session.idle", properties: { sessionID: "s1" } } })

      let state: TaskActivityState = "idle"
      for (const call of spawns) {
        const verb = verbOf(call)
        if (!isEngineActivityKind(verb)) throw new Error(`Unexpected activity verb: ${verb}`)
        state = reduceActivity(state, verb)
      }
      expect(state).toBe("turn_complete")
      expect(spawns.map(verbOf)).toEqual(["turn-start", "turn-complete"])
    })

    it.each([
      {
        error: { name: "APIError", data: { message: "429 rate limit exceeded", statusCode: 429 } },
        failure: "rate_limit",
        note: "429 rate limit exceeded",
      },
      {
        error: { name: "APIError", data: { message: "insufficient credits", statusCode: 402 } },
        failure: "billing",
        note: "insufficient credits",
      },
      { error: { name: "MessageOutputLengthError", data: {} }, failure: "other", note: "MessageOutputLengthError" },
      { error: undefined, failure: "other", note: undefined },
    ])("classifies emitted errors as $failure ($note)", async ({ error, failure, note }) => {
      const { hooks, spawns } = await loadPlugin(vendor, INPUT)
      await hooks.event({ event: { type: "session.error", properties: { sessionID: "s1", error } } })
      expect(spawns.map(verbOf)).toEqual(["turn-failed"])
      const adapter = new OpencodeFamilyHookAdapter(vendor)
      expect(adapter.activityDetailFromPayload("turn-failed", payloadOf(spawns[0]))).toEqual({
        failure,
        ...(note ? { note } : {}),
      })
    })
  })

  it("keeps sub-agent sessions from replacing the root session or completing its turn", async () => {
    const { hooks, spawns } = await loadPlugin("opencode", INPUT)
    await hooks.event({
      event: { type: "session.created", properties: { sessionID: "child", info: { id: "child", parentID: "s1" } } },
    })
    await hooks.event({ event: { type: "session.idle", properties: { sessionID: "child" } } })
    await hooks["chat.message"]({ sessionID: "child" })
    expect(spawns).toHaveLength(0)

    await hooks.event({ event: { type: "permission.asked", properties: { sessionID: "child" } } })
    expect(spawns.map(verbOf)).toEqual(["awaiting-input"])
    expect(payloadOf(spawns[0]).session_id).toBeUndefined()
  })

  it("ignores the high-frequency and unknown events entirely", async () => {
    const { hooks, spawns } = await loadPlugin("opencode", INPUT)
    await Promise.all(
      ["tool.execute.before", "tool.execute.after", "session.deleted", "something.new"].map((type) =>
        hooks.event({ event: { type, properties: { sessionID: "s1" } } }),
      ),
    )
    expect(spawns).toHaveLength(0)
  })

  it("carries the vendor tag of whichever family member it was rendered for", async () => {
    const { hooks, spawns } = await loadPlugin("kilo", INPUT)
    await hooks["chat.message"]({ sessionID: "s1" })
    expect(spawns[0].args[spawns[0].args.indexOf("--engine") + 1]).toBe("kilo")
  })
})

describe("generated opencode plugin source", () => {
  it("exports exactly one binding", () => {
    const source = renderOpencodePluginSource({ vendor: "opencode", invocation: INVOCATION })
    expect(source.match(/^export /gm)).toHaveLength(1)
  })

  it("is deterministic — the same options render the same bytes", () => {
    const a = renderOpencodePluginSource({ vendor: "kilo", invocation: INVOCATION })
    const b = renderOpencodePluginSource({ vendor: "kilo", invocation: INVOCATION })
    expect(a).toBe(b)
    expect(a).not.toBe(renderOpencodePluginSource({ vendor: "opencode", invocation: INVOCATION }))
  })
})

describe("generated opencode 2.x plugin definition", () => {
  it("is the single default export, carrying the 1.x server and the 2.x setup", () => {
    const source = renderOpencodePluginSource({ vendor: "opencode", invocation: INVOCATION, module: "definition" })
    expect(source.match(/^export /gm)).toEqual(["export "])
    expect(source).toMatch(/^export default \{ id: "rove-agent-state", server: RoveAgentState, setup \}$/m)
  })

  it("reports only its own directory's sessions from the shared event stream", async () => {
    const { definition, spawns } = loadDefinition()
    const at = (directory: string) => ({ directory })
    const events = [
      { type: "session.created", data: { sessionID: "s1" }, location: at("/repo/a") },
      { type: "session.inbox.enqueued", data: { sessionID: "s1" }, location: at("/repo/a") },
      { type: "session.execution.started", data: { sessionID: "s1" } },
      { type: "session.inbox.enqueued", data: { sessionID: "other" }, location: at("/repo/b") },
      { type: "session.execution.started", data: { sessionID: "other" } },
      { type: "session.created", data: { sessionID: "kid", parentID: "s1" }, location: at("/repo/a") },
      { type: "session.execution.succeeded", data: { sessionID: "kid" } },
      { type: "permission.asked", data: { sessionID: "s1" }, location: at("/repo/a") },
      { type: "form.created", data: { form: { sessionID: "kid" } }, location: at("/repo/a") },
      {
        type: "session.execution.failed",
        data: { sessionID: "s1", error: { type: "api", message: "429 rate limit" } },
      },
      { type: "session.execution.succeeded", data: { sessionID: "s1" } },
    ]
    const stream = async function* () {
      yield* events
    }
    const cleanup = definition.setup({ location: { directory: "/repo/a" }, event: { subscribe: stream } })
    await vi.waitFor(() => expect(spawns).toHaveLength(6))
    cleanup?.()
    expect(spawns.map((c) => [verbOf(c), payloadOf(c)])).toEqual([
      ["session-start", { cwd: "/repo/a", session_id: "s1" }],
      ["turn-start", { cwd: "/repo/a", session_id: "s1" }],
      ["awaiting-input", { cwd: "/repo/a", session_id: "s1", waiting: "permission" }],
      ["awaiting-input", { cwd: "/repo/a" }],
      ["turn-failed", { cwd: "/repo/a", session_id: "s1", error_message: "429 rate limit" }],
      ["turn-complete", { cwd: "/repo/a", session_id: "s1" }],
    ])
  })
})

describe("opencodeTakesDefinition", () => {
  it.each([
    ["opencode v2.2.1", true],
    ["1.19.6", true],
    ["1.3.4", true],
    ["1.3.3", false],
    ["0.6.3", false],
    [null, true],
  ])("%s → %s", (output, expected) => {
    expect(opencodeTakesDefinition(output)).toBe(expected)
  })
})

describe("opencodeFamilyPluginPath", () => {
  it("uses each vendor's own config dir and plugin subdirectory", () => {
    expect(opencodeFamilyConfigDir("opencode", "/home/x")).toBe(join("/home/x", ".config", "opencode"))
    expect(opencodeFamilyPluginPath("opencode", "/home/x")).toBe(
      join("/home/x", ".config", "opencode", "plugins", "rove-agent-state.js"),
    )
    expect(opencodeFamilyPluginPath("kilo", "/home/x")).toBe(
      join("/home/x", ".config", "kilo", "plugin", "rove-agent-state.js"),
    )
  })
})

describe("OpencodeFamilyHookAdapter install", () => {
  let home: string

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "rove-opencode-"))
    vi.stubGlobal("Bun", { which: () => "/usr/local/bin/rove" })
  })
  afterEach(() => {
    rmSync(home, { recursive: true, force: true })
    vi.unstubAllGlobals()
  })

  it("writes nothing at all when the CLI was never installed here", async () => {
    const adapter = new OpencodeFamilyHookAdapter("opencode")
    const file = opencodeFamilyPluginPath("opencode", home)
    expect(await adapter.installActivityHooks(file)).toEqual({ ok: true })
    expect(existsSync(join(home, ".config", "opencode"))).toBe(false)
  })

  it("installs into an existing config dir, and a second run is byte-identical", async () => {
    const adapter = new OpencodeFamilyHookAdapter("kilo")
    mkdirSync(join(home, ".config", "kilo"), { recursive: true })
    const file = opencodeFamilyPluginPath("kilo", home)
    expect(await adapter.installActivityHooks(file)).toEqual({ ok: true })
    const first = readFileSync(file, "utf8")
    expect(first).toContain("--engine")
    await adapter.installActivityHooks(file)
    expect(readFileSync(file, "utf8")).toBe(first)
  })

  it("writes the 2.x definition or the legacy named export by installed opencode version", async () => {
    mkdirSync(join(home, ".config", "opencode"), { recursive: true })
    const file = opencodeFamilyPluginPath("opencode", home)
    await new OpencodeFamilyHookAdapter("opencode", async () => "opencode v2.2.1").installActivityHooks(file)
    expect(readFileSync(file, "utf8")).toContain("export default {")
    await new OpencodeFamilyHookAdapter("opencode", async () => "0.6.3").installActivityHooks(file)
    expect(readFileSync(file, "utf8")).toContain("export const RoveAgentState")
    expect(readFileSync(file, "utf8")).not.toContain("export default")
  })

  it("removal deletes the file Rove owns and is safe to repeat", async () => {
    const adapter = new OpencodeFamilyHookAdapter("opencode")
    mkdirSync(join(home, ".config", "opencode"), { recursive: true })
    const file = opencodeFamilyPluginPath("opencode", home)
    await adapter.installActivityHooks(file)
    await adapter.removeActivityHooks(file)
    expect(existsSync(file)).toBe(false)
    await adapter.removeActivityHooks(file)
  })
})

describe("OpencodeFamilyHookAdapter payload readers", () => {
  const adapter = new OpencodeFamilyHookAdapter("opencode")

  it("classifies a failure by what the daemon does about it", () => {
    expect(adapter.activityDetailFromPayload("turn-failed", { error_message: "429 rate limit" })).toEqual({
      failure: "rate_limit",
      note: "429 rate limit",
    })
    expect(adapter.activityDetailFromPayload("turn-failed", { error_message: "insufficient credits" })).toMatchObject({
      failure: "billing",
    })
    expect(adapter.activityDetailFromPayload("turn-failed", {})).toEqual({ failure: "other" })
  })

  it("names which wait it is", () => {
    expect(adapter.activityDetailFromPayload("awaiting-input", { waiting: "input" })).toEqual({ waiting: "input" })
    expect(adapter.activityDetailFromPayload("awaiting-input", {})).toEqual({ waiting: "permission" })
    expect(adapter.activityDetailFromPayload("turn-start", {})).toBeUndefined()
  })

  it("takes the session id and answers nothing without one", () => {
    expect(adapter.sessionFromPayload({ session_id: "s1" })).toEqual({ sessionId: "s1" })
    expect(adapter.sessionFromPayload({})).toBeUndefined()
  })
})
