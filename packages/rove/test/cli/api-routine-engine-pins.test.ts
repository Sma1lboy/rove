import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { describe, expect, it } from "vitest"
import { FakeClient, stubRuntime } from "./api-handler-fixtures.ts"

const created = () => ({ automation: { id: "r1" } })

function createArgs(...extra: string[]): string[] {
  return ["--repo", "/repo", "--name", "nightly", "--prompt", "audit", "--schedule", "0 9 * * *", ...extra]
}

const expected = (engine: string) => [
  "--repo=/repo",
  "--name=nightly",
  "--prompt=audit",
  "--schedule=0 9 * * *",
  "--model=opus",
  engine,
]

describe("routine engine pins", () => {
  it("sends the model and effort a routine's runs launch with", async () => {
    const client = new FakeClient({ "automation.create": created })
    await invokeVerb("routine-create", createArgs("--vendor", "codex", "--model", "gpt-5.5", "--effort", "high"), {
      client,
      runtime: stubRuntime(),
    })
    expect(client.requests[0]?.payload).toMatchObject({ vendor: "codex", model: "gpt-5.5", effort: "high" })
  })

  it("judges a create without --vendor against the repo's default engine", async () => {
    const client = new FakeClient({ "automation.create": created })
    const runtime = stubRuntime({ defaultVendor: async () => "kimi" })
    await expect(invokeVerb("routine-create", createArgs("--effort", "high"), { client, runtime })).rejects.toThrow(
      /declares no reasoning effort/,
    )
    expect(client.requests).toEqual([])
  })

  it("refuses another engine's model when --vendor is left out", async () => {
    const client = new FakeClient({ "automation.create": created })
    const runtime = stubRuntime({ defaultVendor: async () => "codex" })
    await expect(
      invokeVerb("routine-create", createArgs("--model", "opus"), { client, runtime }),
    ).rejects.toMatchObject({
      code: "BAD_MODEL",
      data: { nextCommandArgs: ["api", "routine-create", ...expected("--vendor=claude")] },
    })
    expect(client.requests).toEqual([])
  })

  it("judges an update against the routine's stored engine", async () => {
    const client = new FakeClient({
      "automation.list": () => ({ automations: [{ id: "r1", repo: "/repo", vendor: "codex" }] }),
      "automation.update": created,
    })
    const runtime = stubRuntime()
    await expect(
      invokeVerb("routine-update", ["--id", "r1", "--effort", "turbo"], { client, runtime }),
    ).rejects.toThrow(/does not accept effort level "turbo"/)
    await invokeVerb("routine-update", ["--id", "r1", "--effort", "xhigh"], { client, runtime })
    expect(client.requests.find((r) => r.name === "automation.update")?.payload).toEqual({ id: "r1", effort: "xhigh" })
  })

  it.each([
    { flags: ["--vendor", "kimi"], code: "BAD_EFFORT" },
    { flags: ["--vendor", ""], code: "BAD_EFFORT" },
    { flags: ["--vendor", "kimi", "--model", "sonnet"], code: "BAD_EFFORT" },
    { flags: ["--vendor", "kimi", "--model", ""], code: "BAD_EFFORT" },
    { flags: ["--vendor", "bob", "--effort", ""], code: "BAD_MODEL" },
    { flags: ["--vendor", "bob", "--effort", "high"], code: "BAD_MODEL" },
  ])("rejects incompatible retained pins for $flags", async ({ flags, code }) => {
    const client = new FakeClient({
      "automation.list": () => ({
        automations: [{ id: "r1", repo: "/repo", vendor: "codex", model: "gpt-5.5", modelEffort: "high" }],
      }),
      "automation.update": created,
    })
    await expect(
      invokeVerb("routine-update", ["--id", "r1", ...flags], {
        client,
        runtime: stubRuntime({ defaultVendor: async () => "kimi" }),
      }),
    ).rejects.toMatchObject({ code })
    expect(client.requests.some((r) => r.name === "automation.update")).toBe(false)
  })

  it.each([
    { vendor: "claude", flags: ["--effort", "ultra"], code: "BAD_EFFORT" },
    { vendor: "bob", flags: ["--model", "gpt-5.5"], code: "BAD_MODEL" },
  ])("checks pins against $vendor when clearing the vendor", async ({ vendor, flags, code }) => {
    const client = new FakeClient({
      "automation.list": () => ({ automations: [{ id: "r1", repo: "/repo", vendor: "codex" }] }),
      "automation.update": created,
    })
    const runtime = stubRuntime({ defaultVendor: async () => vendor })
    await expect(
      invokeVerb("routine-update", ["--id", "r1", "--vendor", "", ...flags], {
        client,
        runtime,
      }),
    ).rejects.toMatchObject({ code })
    expect(client.requests.some((r) => r.name === "automation.update")).toBe(false)
  })

  it.each(["claude", ""])("stores the engine a vendor change to '%s' resolves to", async (vendor) => {
    const client = new FakeClient({
      "automation.list": () => ({
        automations: [{ id: "r1", repo: "/repo", vendor: "codex", model: "gpt-5.5", modelEffort: "high" }],
      }),
      "automation.update": created,
    })
    await invokeVerb("routine-update", ["--id", "r1", "--vendor", vendor, "--effort", ""], {
      client,
      runtime: stubRuntime({ defaultVendor: async () => "claude" }),
    })
    expect(client.requests.find((r) => r.name === "automation.update")?.payload).toEqual({
      id: "r1",
      vendor: "claude",
      effort: null,
    })
  })

  it("clears a pin with an empty value", async () => {
    const client = new FakeClient({
      "automation.list": () => ({
        automations: [{ id: "r1", repo: "/repo", vendor: "codex", model: "gpt-5.5", modelEffort: "high" }],
      }),
      "automation.update": created,
    })
    await invokeVerb("routine-update", ["--id", "r1", "--model", "", "--effort", ""], {
      client,
      runtime: stubRuntime(),
    })
    expect(client.requests.find((r) => r.name === "automation.update")?.payload).toEqual({
      id: "r1",
      model: null,
      effort: null,
    })
  })
})

it("switches a standing routine without validating the previous engine's pins against the new one", async () => {
  const client = new FakeClient({
    "automation.list": () => ({
      automations: [{ id: "r1", persistentSession: true, vendor: "codex", model: "gpt-5.5", modelEffort: "high" }],
    }),
    "automation.update": created,
  })
  await invokeVerb("routine-update", ["--id", "r1", "--vendor", "kimi"], { client, runtime: stubRuntime() })
  expect(client.requests.at(-1)?.payload).toEqual({ id: "r1", vendor: "kimi" })
})
