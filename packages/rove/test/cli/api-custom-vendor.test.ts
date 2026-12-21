import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { verbSchema } from "@sma1lboy/rove-api/cli/api/verbs/schema.ts"
import { findVerb } from "@sma1lboy/rove-api/cli/api/verbs/verbs.ts"
import { GENERIC_PROTOCOL, resolveCommandProtocol } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { ALL_VENDORS } from "@sma1lboy/rove-core/types/vendor.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { FakeClient, openedTab, stubRuntime, taskFixture } from "./api-handler-fixtures.ts"

vi.mock("@sma1lboy/rove-core/engine/routing/model-lists.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@sma1lboy/rove-core/engine/routing/model-lists.ts")>()),
  listPiModels: async () => [{ id: "openai/gpt-5.1" }],
  listOmpModels: async () => [{ id: "anthropic/claude-opus-5" }],
}))

let home: string
let originalHome: string | undefined

function writeState(state: Record<string, unknown>): void {
  const dir = join(home, ".config", "rove")
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, "state.json"), JSON.stringify(state), "utf8")
}

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-custom-vendor-"))
  originalHome = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = home
})

afterEach(() => {
  if (originalHome === undefined) {
    // biome-ignore lint/performance/noDelete: the var must be truly unset when it started unset.
    delete process.env.ROVE_HOME_DIR
  } else process.env.ROVE_HOME_DIR = originalHome
  rmSync(home, { recursive: true, force: true })
})

const runtime = stubRuntime({ openTab: openedTab })

describe("engine-list", () => {
  it("shows every built-in with the command it actually launches", async () => {
    writeState({})
    const { engines } = (await invokeVerb("engine-list", [], { client: null, runtime })) as {
      engines: Array<{ id: string; command: string; protocol: string; builtin: boolean }>
    }
    expect(engines.map((e) => e.id)).toEqual([...ALL_VENDORS])
    const claude = engines.find((e) => e.id === "claude")
    expect(claude).toMatchObject({ command: "claude", protocol: "claude", builtin: true })
  })

  it("reflects a user's launch-command override rather than the built-in default", async () => {
    writeState({ "engineCommand.claude": "claudecpa --model opus" })
    const { engines } = (await invokeVerb("engine-list", [], { client: null, runtime })) as {
      engines: Array<{ id: string; command: string }>
    }
    expect(engines.find((e) => e.id === "claude")?.command).toBe("claudecpa --model opus")
  })

  it("lists a registered preset with its declared protocol", async () => {
    writeState({
      customEngineIds: ["my-pi"],
      "engineCommand.my-pi": "my-pi --interactive",
      "engineName.my-pi": "Pi",
      "engineProtocol.my-pi": "claude",
    })
    const { engines } = (await invokeVerb("engine-list", [], { client: null, runtime })) as {
      engines: Array<{ id: string; name: string; command: string; protocol: string; builtin: boolean }>
    }
    expect(engines.find((e) => e.id === "my-pi")).toEqual({
      id: "my-pi",
      name: "Pi",
      command: "my-pi --interactive",
      protocol: "claude",
      builtin: false,
      models: [{ id: "fable" }, { id: "opus" }, { id: "sonnet" }],
    })
  })

  it("a preset registered without a protocol reads as generic, not as claude", async () => {
    writeState({ customEngineIds: ["aider"], "engineCommand.aider": "aider" })
    const { engines } = (await invokeVerb("engine-list", [], { client: null, runtime })) as {
      engines: Array<{ id: string; protocol: string; models: unknown }>
    }
    expect(engines.find((e) => e.id === "aider")?.protocol).toBe(GENERIC_PROTOCOL)
    expect(engines.find((e) => e.id === "aider")?.models).toBeNull()
    expect(engines.find((e) => e.id === "copilot")?.models).toBeNull()
  })
})

describe("protocol resolution from a raw command", () => {
  it("a preset id wins over a coincidental binary of the same name", () => {
    writeState({
      customEngineIds: ["myclaude"],
      "engineCommand.myclaude": "claude",
      "engineProtocol.myclaude": "codex",
    })
    expect(resolveCommandProtocol("myclaude")).toBe("codex")
  })

  it("a built-in binary resolves through wrappers, as the process probe does", () => {
    writeState({})
    expect(resolveCommandProtocol("claude --model opus")).toBe("claude")
    expect(resolveCommandProtocol("env FOO=1 codex")).toBe("codex")
  })

  it("a command line matching a preset's OWN command inherits its protocol", () => {
    writeState({
      customEngineIds: ["my-pi"],
      "engineCommand.my-pi": "my-pi-cli --interactive",
      "engineProtocol.my-pi": "claude",
    })
    expect(resolveCommandProtocol("my-pi-cli --other-flag")).toBe("claude")
  })

  it("an unrecognisable command is generic — never a guessed vendor", () => {
    writeState({})
    expect(resolveCommandProtocol("some-random-agent --go")).toBe(GENERIC_PROTOCOL)
    expect(resolveCommandProtocol("")).toBe(GENERIC_PROTOCOL)
  })
})

describe("the dispatch face takes a command, not an engine enum", () => {
  it("`add --command` carries a registered preset id through to task.create", async () => {
    writeState({ customEngineIds: ["my-pi"], "engineCommand.my-pi": "my-pi", "engineProtocol.my-pi": "claude" })
    const client = new FakeClient({ "task.create": () => ({ taskId: "t9", task: taskFixture({ id: "t9" }) }) })
    await invokeVerb("add", ["--repo", "/repo/x", "--command", "my-pi", "--start"], { client, runtime })
    expect(client.requests[0]?.payload).toMatchObject({ command: "my-pi", vendor: "claude" })
  })

  it("`add --command` takes a raw command line no registry knows", async () => {
    writeState({})
    const client = new FakeClient({ "task.create": () => ({ taskId: "t9", task: taskFixture({ id: "t9" }) }) })
    await invokeVerb("add", ["--repo", "/repo/x", "--command", "aider --model sonnet", "--start"], { client, runtime })
    expect(client.requests[0]?.payload).toMatchObject({ command: "aider --model sonnet", vendor: GENERIC_PROTOCOL })
  })
})

describe("--vendor discovery on the surfaces that still use it", () => {
  function vendorValues(detail: unknown): string[] {
    const flags = (detail as { flags: { name: string; values?: string[] }[] }).flags
    return flags.find((f) => f.name === "vendor")?.values ?? []
  }

  it("verbSchema lists registered custom engines in --vendor values", () => {
    writeState({ customEngineIds: ["claudecpa"] })
    const detail = verbSchema(findVerb("workitem-start")!)
    expect(vendorValues(detail)).toContain("claudecpa")
    expect(vendorValues(detail)).toContain("claude")
  })

  it.each([
    ["routine-create", ["--repo", "/repo/x", "--name", "nightly", "--prompt", "go", "--schedule", "0 9 * * MON"]],
    ["workitem-start", ["--repo", "/repo/x", "--number", "7"]],
  ])("%s accepts a shipped contrib engine id", async (verb, argv) => {
    writeState({})
    const client = new FakeClient({
      "automation.create": () => ({ ok: true }),
      "workitem.start": () => ({ ok: true }),
    })
    await invokeVerb(verb, [...argv, "--vendor", "opencode"], { client, runtime })
    expect(client.requests[0]?.payload).toMatchObject({ vendor: "opencode" })
  })

  it("still rejects an engine id nothing registers", async () => {
    writeState({})
    await expect(
      invokeVerb("workitem-start", ["--repo", "/repo/x", "--number", "7", "--vendor", "nope"], {
        client: new FakeClient({}),
        runtime,
      }),
    ).rejects.toThrow(/--vendor/)
  })
})
