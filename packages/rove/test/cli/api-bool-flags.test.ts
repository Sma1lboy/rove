import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { parseFlags } from "@sma1lboy/rove-api/cli/api/verbs/flags.ts"
import { describe, expect, it } from "vitest"
import { FakeClient, expectApiError, stubRuntime } from "./api-handler-fixtures.ts"

describe("a bool flag takes the space form", () => {
  const bools = new Set(["force"])

  it.each(["false", "true", "0", "no", "1", "yes"])("consumes a following boolean literal %s", (raw) => {
    expect([...parseFlags(["--force", raw], bools).flags]).toEqual([["force", raw]])
  })

  it("stays a presence flag when the next element is not a boolean literal", () => {
    expect([...parseFlags(["--force"], bools).flags]).toEqual([["force", "true"]])
    expect([...parseFlags(["--force", "--task-id", "T"], bools).flags]).toEqual([
      ["force", "true"],
      ["task-id", "T"],
    ])
  })
})

describe("routine-update --persistent-session", () => {
  it("sends false when explicitly disabled, and omits the key when absent", async () => {
    const client = new FakeClient({ "automation.update": () => ({ ok: true }) })
    await invokeVerb("routine-update", ["--id", "r1", "--persistent-session", "false"], {
      client,
      runtime: stubRuntime(),
    })
    await invokeVerb("routine-update", ["--id", "r1", "--persistent-session"], { client, runtime: stubRuntime() })
    await invokeVerb("routine-update", ["--id", "r1", "--name", "n"], { client, runtime: stubRuntime() })
    expect(client.requests.map((r) => r.payload)).toEqual([
      { id: "r1", persistentSession: false },
      { id: "r1", persistentSession: true },
      { id: "r1", name: "n" },
    ])
  })
})

describe("add validates prompt flags before it creates anything", () => {
  it("rejects --prompt with --prompt-file without issuing task.create", async () => {
    const client = new FakeClient({ "task.create": () => ({ taskId: "t1", task: {} }) })
    await expectApiError(
      () =>
        invokeVerb("add", ["--repo", process.cwd(), "--prompt", "hi", "--prompt-file", "/etc/hosts"], {
          client,
          runtime: stubRuntime(),
        }),
      "BAD_FLAG",
    )
    expect(client.requestNames).not.toContain("task.create")
  })
})

describe("an empty target, like an unset shell variable, never falls back to another session", () => {
  it.each([
    ["send", ["--task-id", "", "--prompt", "hi"]],
    ["send", ["--task-id=", "--prompt", "hi"]],
    ["send", ["--task-id", "T", "--tab", "", "--prompt", "hi"]],
    ["read-output", ["--task-id", ""]],
    ["collect", ["--group", "", "--repo", "/r"]],
  ])("%s %j is refused before anything is asked of the daemon", async (verb, argv) => {
    const client = new FakeClient({})
    await expectApiError(() => invokeVerb(verb, argv, { client, runtime: stubRuntime() }), "MISSING_FLAG")
    expect(client.requests).toEqual([])
  })
})
