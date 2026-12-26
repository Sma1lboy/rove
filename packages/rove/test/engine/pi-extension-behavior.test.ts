import { renderPiExtensionSource } from "@sma1lboy/rove-core/engine/adapters/pi-local/extension-source.ts"
import { ROVE_HOOK_VERSION } from "@sma1lboy/rove-core/engine/hooks/json-hooks.ts"
import { describe, expect, it } from "vitest"

interface ExecCall {
  readonly command: string
  readonly args: readonly string[]
}

interface FakePi {
  readonly api: Record<string, unknown>
  readonly execs: ExecCall[]
  fire(event: string, payload?: unknown, ctx?: unknown): Promise<void>
  registered(): readonly string[]
}

function fakePi(): FakePi {
  const handlers = new Map<string, Array<(event: unknown, ctx: unknown) => unknown>>()
  const execs: ExecCall[] = []
  const api = {
    on(name: string, handler: (event: unknown, ctx: unknown) => unknown) {
      handlers.set(name, [...(handlers.get(name) ?? []), handler])
    },
    exec(command: string, args: string[]) {
      execs.push({ command, args })
      return Promise.resolve({ stdout: "", stderr: "", code: 0 })
    },
  }
  return {
    api,
    execs,
    registered: () => [...handlers.keys()],
    async fire(event, payload = {}, ctx = {}) {
      for (const handler of handlers.get(event) ?? []) await handler(payload, ctx)
      await Promise.resolve()
    },
  }
}

const CONTEXT = {
  cwd: "/repo/worktree",
  sessionManager: {
    getSessionId: () => "sess-1",
    getSessionFile: () => "/home/u/.omp/agent/sessions/-x/2026-01-01_sess-1.jsonl",
  },
}

function payloadOf(call: ExecCall): Record<string, unknown> {
  const flag = call.args.indexOf("--payload")
  return JSON.parse(call.args[flag + 1] as string) as Record<string, unknown>
}

function loadFactory(source: string, env: NodeJS.ProcessEnv = {}, pid = 1): (pi: unknown) => void {
  return new Function("process", source.replace("export default ", "return "))({ env, pid }) as (pi: unknown) => void
}

describe("the generated pi-family extension", () => {
  function load(vendor: "pi" | "omp", toolEvents = false): FakePi {
    const factory = loadFactory(renderPiExtensionSource({ vendor, invocation: ["rove"], toolEvents }))
    const pi = fakePi()
    factory(pi.api)
    return pi
  }

  it("reports a turn start and a turn end as normalized verbs", async () => {
    const pi = load("omp")
    await pi.fire("turn_start", { type: "turn_start" }, CONTEXT)
    await pi.fire("agent_end", { type: "agent_end", messages: [] }, CONTEXT)

    expect(pi.execs.map((c) => c.args[1])).toEqual(["turn-start", "turn-complete"])
    expect(pi.execs[0]?.command).toBe("rove")
    expect(pi.execs[0]?.args.slice(2, 7)).toEqual([
      "--engine",
      "omp",
      "--hook-version",
      String(ROVE_HOOK_VERSION),
      "--payload",
    ])
  })

  it("carries the session identity and cwd the daemon needs", async () => {
    const pi = load("pi")
    await pi.fire("turn_start", {}, CONTEXT)
    expect(payloadOf(pi.execs[0] as ExecCall)).toEqual({
      session_id: "sess-1",
      transcript_path: "/home/u/.omp/agent/sessions/-x/2026-01-01_sess-1.jsonl",
      cwd: "/repo/worktree",
    })
  })

  it("does not call a scheduled continuation the end of the turn", async () => {
    const pi = load("omp")
    await pi.fire("agent_end", { type: "agent_end", willContinue: true }, CONTEXT)
    expect(pi.execs).toEqual([])
  })

  it("only the main agent reports activity even when each omp agent loads its own extension", async () => {
    const lead = load("omp", true)
    const child = load("omp", true)
    const sub = { agent: { kind: "sub" }, sessionManager: { getSessionId: () => "sub" } }
    await lead.fire("turn_start", {}, CONTEXT)
    await child.fire("session_start", {}, sub)
    await child.fire("turn_start", {}, sub)
    await child.fire("tool_call", { toolName: "ask" }, sub)
    await child.fire("message_end", { message: { role: "assistant", stopReason: "error" } }, sub)
    await child.fire("agent_end", {}, sub)
    await child.fire("session_shutdown", {}, sub)
    expect(child.execs).toEqual([])
    await lead.fire("agent_end", {}, CONTEXT)
    expect(lead.execs.map((call) => [call.args[1], payloadOf(call).session_id])).toEqual([
      ["turn-start", "sess-1"],
      ["turn-complete", "sess-1"],
    ])
  })

  it.each(["pi", "omp"] as const)(
    "keeps a user's %s fork and ignores a task fork without agent metadata",
    async (vendor) => {
      const pi = load(vendor)
      const fork = (forkTrigger?: string) => ({
        sessionManager: {
          getSessionId: () => "fork",
          getHeader: () => ({ parentSession: "/original.jsonl", forkTrigger }),
        },
      })
      await pi.fire("session_start", { reason: "fork" }, fork(vendor === "omp" ? "fork" : undefined))
      await pi.fire("agent_end", {}, fork("task"))
      expect(pi.execs.map((call) => [call.args[1], payloadOf(call).session_id])).toEqual([["session-start", "fork"]])
    },
  )

  it("ignores a nested pi process in the same tab but accepts a reload or a separately managed tab", async () => {
    const env = { ROVE_TASK_ID: "task", ROVE_TAB_ID: "tab-1" }
    const source = renderPiExtensionSource({ vendor: "pi", invocation: ["rove"] })
    const start = async (pid: number, vars: NodeJS.ProcessEnv) => {
      const pi = fakePi()
      loadFactory(source, vars, pid)(pi.api)
      await pi.fire("session_start", {}, CONTEXT)
      await pi.fire("agent_end", {}, CONTEXT)
      return pi.execs.map((call) => call.args[1])
    }
    const events = ["session-start", "turn-complete"]
    expect(await start(1, env)).toEqual(events)
    expect(await start(2, { ...env })).toEqual([])
    expect(await start(1, env)).toEqual(events)
    expect(await start(3, { ...env, ROVE_TAB_ID: "tab-2" })).toEqual(events)
  })

  it("reads a failed and an aborted assistant message as turn edges", async () => {
    const pi = load("omp")
    await pi.fire("message_end", { message: { role: "assistant", stopReason: "error", errorMessage: "429" } }, CONTEXT)
    await pi.fire("message_end", { message: { role: "assistant", stopReason: "aborted" } }, CONTEXT)
    await pi.fire("message_end", { message: { role: "assistant", stopReason: "stop" } }, CONTEXT)
    await pi.fire("message_end", { message: { role: "user" } }, CONTEXT)

    expect(pi.execs.map((c) => c.args[1])).toEqual(["turn-failed", "turn-interrupted"])
    expect(payloadOf(pi.execs[0] as ExecCall).error_message).toBe("429")
  })

  it("reports a give-up after auto-retries, but not a recovered retry", async () => {
    const pi = load("omp")
    await pi.fire("auto_retry_end", { success: true, attempt: 1 }, CONTEXT)
    await pi.fire("auto_retry_end", { success: false, finalError: "insufficient credits" }, CONTEXT)
    expect(pi.execs.map((c) => c.args[1])).toEqual(["turn-failed"])
    expect(payloadOf(pi.execs[0] as ExecCall).error_message).toBe("insufficient credits")
  })

  it("marks an approval prompt as needing a human, and its resolution as running again", async () => {
    const pi = load("omp")
    await pi.fire("tool_approval_requested", { type: "tool_approval_requested", toolName: "bash" }, CONTEXT)
    expect(payloadOf(pi.execs[0] as ExecCall).waiting).toBe("permission")
    await pi.fire("tool_approval_resolved", { type: "tool_approval_resolved", approved: true }, CONTEXT)
    expect(pi.execs.map((c) => c.args[1])).toEqual(["awaiting-input", "turn-start"])
  })

  it("reports a question tool as needing a human, but only for that tool", async () => {
    const pi = load("omp")
    await pi.fire("tool_call", { toolName: "bash" }, CONTEXT)
    expect(pi.execs).toEqual([])
    await pi.fire("tool_call", { toolName: "ask" }, CONTEXT)
    expect(pi.execs.map((c) => c.args[1])).toEqual(["awaiting-input"])
    expect(payloadOf(pi.execs[0] as ExecCall).waiting).toBe("input")
  })

  it("reports the session end last, and awaits it so it survives exit", async () => {
    const pi = load("pi")
    await pi.fire("session_shutdown", {}, CONTEXT)
    expect(pi.execs.map((c) => c.args[1])).toEqual(["session-end"])
  })

  it("keeps the high-volume tool family out unless the volume gate is on", async () => {
    const off = load("pi")
    await off.fire("tool_call", { toolName: "bash" }, CONTEXT)
    expect(off.execs).toEqual([])

    const on = load("pi", true)
    await on.fire("tool_call", { toolName: "bash" }, CONTEXT)
    await on.fire("tool_result", { toolName: "bash", isError: false }, CONTEXT)
    await on.fire("tool_result", { toolName: "bash", isError: true }, CONTEXT)
    expect(on.execs.map((c) => c.args[1])).toEqual(["tool-pre", "tool-post", "tool-failed"])
    expect(payloadOf(on.execs[0] as ExecCall).tool_name).toBe("bash")
  })

  it("never lets a failing spawn surface as an engine error", async () => {
    const factory = loadFactory(renderPiExtensionSource({ vendor: "omp", invocation: ["rove"], toolEvents: false }))
    const pi = fakePi()
    factory({
      on: pi.api.on,
      exec: () => {
        throw new Error("spawn failed")
      },
    })
    await expect(pi.fire("turn_start", {}, CONTEXT)).resolves.toBeUndefined()
  })
})
