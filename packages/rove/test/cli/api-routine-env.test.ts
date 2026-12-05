import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { describe, expect, it } from "vitest"
import { FakeClient, stubRuntime } from "./api-handler-fixtures.ts"

const ok = () => ({ automation: { id: "r1" } })

describe("routine env isolation CLI flags", () => {
  it("forwards --scrub-env and deduplicated --env-allow on routine-create", async () => {
    const client = new FakeClient({ "automation.create": ok })
    await invokeVerb(
      "routine-create",
      [
        "--repo",
        "/repo",
        "--name",
        "Safe audit",
        "--prompt",
        "Check deps",
        "--schedule",
        "0 9 * * *",
        "--scrub-env",
        "--env-allow",
        " GITHUB_TOKEN , AWS_REGION , GITHUB_TOKEN ",
      ],
      { client, runtime: stubRuntime() },
    )
    expect(client.requests[0]).toEqual({
      name: "automation.create",
      payload: {
        repo: "/repo",
        name: "Safe audit",
        prompt: "Check deps",
        schedule: "0 9 * * *",
        scrubEnv: true,
        envAllow: ["GITHUB_TOKEN", "AWS_REGION"],
      },
    })
  })

  it("supports toggling --scrub-env and clearing --env-allow via empty string on routine-update", async () => {
    const client = new FakeClient({ "automation.update": ok })
    await invokeVerb("routine-update", ["--id", "r1", "--scrub-env=false", "--env-allow", ""], {
      client,
      runtime: stubRuntime(),
    })
    expect(client.requests[0]).toEqual({
      name: "automation.update",
      payload: {
        id: "r1",
        scrubEnv: false,
        envAllow: null,
      },
    })

    await invokeVerb("routine-update", ["--id", "r1", "--scrub-env", "--env-allow", "OPENAI_API_KEY"], {
      client,
      runtime: stubRuntime(),
    })
    expect(client.requests[1]).toEqual({
      name: "automation.update",
      payload: {
        id: "r1",
        scrubEnv: true,
        envAllow: ["OPENAI_API_KEY"],
      },
    })
  })

  it("rejects invalid or empty --env-allow variable names", async () => {
    const client = new FakeClient({ "automation.create": ok, "automation.update": ok })
    await expect(
      invokeVerb(
        "routine-create",
        ["--repo", "/repo", "--name", "bad", "--prompt", "p", "--schedule", "0 9 * * *", "--env-allow", "BAD-NAME"],
        { client, runtime: stubRuntime() },
      ),
    ).rejects.toMatchObject({ code: "BAD_FLAG" })

    await expect(
      invokeVerb("routine-update", ["--id", "r1", "--env-allow", ",,,"], { client, runtime: stubRuntime() }),
    ).rejects.toMatchObject({ code: "BAD_FLAG" })
  })

  it("exposes --scrub-env and --env-allow in rove api schema", async () => {
    const createSchema = (await invokeVerb("schema", ["--verb", "routine-create"], {
      client: null,
      runtime: stubRuntime(),
    })) as { flags: { name: string }[] }
    const updateSchema = (await invokeVerb("schema", ["--verb", "routine-update"], {
      client: null,
      runtime: stubRuntime(),
    })) as { flags: { name: string }[] }

    expect(createSchema.flags.map((f) => f.name)).toEqual(expect.arrayContaining(["scrub-env", "env-allow"]))
    expect(updateSchema.flags.map((f) => f.name)).toEqual(expect.arrayContaining(["scrub-env", "env-allow"]))
  })
})
