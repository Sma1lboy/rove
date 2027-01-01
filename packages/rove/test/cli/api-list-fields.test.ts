import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { describe, expect, it } from "vitest"
import { FakeClient, expectApiError, stubRuntime, taskFixture } from "./api-handler-fixtures.ts"

const now = Date.now()
const extra = { name: "api", repo: "/api", branch: "b", worktreePath: "/wt/api" }

function fleet() {
  return new FakeClient({
    "task.list": () => ({
      activeTaskId: "busy",
      tasks: [
        taskFixture({ id: "busy", status: "in_progress", prompt: "a very long brief ".repeat(200) }),
        taskFixture({ id: "multi", status: "backlog", extraRepos: [extra] }),
      ],
    }),
    "debug.inspect": () => ({ activity: { tasks: { busy: { state: "running", at: now } } } }),
  })
}

const list = (argv: string[]) => invokeVerb("list", argv, { client: fleet(), runtime: stubRuntime() })

describe("list --fields", () => {
  it("keeps only the named keys, including ones list derives, and leaves the envelope alone", async () => {
    const result = await list(["--fields", "id,status,repoCount"])
    expect(result).toEqual({
      activeTaskId: "busy",
      tasks: [
        { id: "busy", status: "in_progress" },
        { id: "multi", status: "backlog", repoCount: 2 },
      ],
    })
  })

  it("projects after filtering, so a filter's derived key can be kept", async () => {
    const result = (await list(["--activity", "running", "--fields", "id,activity"])) as {
      tasks: Array<Record<string, unknown>>
    }
    expect(result.tasks).toEqual([{ id: "busy", activity: expect.objectContaining({ state: "running" }) }])
  })

  it("leaves the long keys out by default and says which; --full and --fields bring them back", async () => {
    const rows = async (argv: string[]) =>
      (await list(argv)) as { omittedFields?: string[]; tasks: Array<Record<string, unknown>> }
    const slim = await rows([])
    expect(slim.tasks[0]).toMatchObject({ id: "busy", status: "in_progress" })
    expect(slim.tasks[0]).not.toHaveProperty("prompt")
    expect(slim.omittedFields).toEqual(["prompt", "prStatus", "sessionPrs"])
    for (const argv of [["--full"], ["--fields", "id,prompt"]]) {
      const kept = await rows(argv)
      expect(kept.tasks[0]).toHaveProperty("prompt")
      expect(kept).not.toHaveProperty("omittedFields")
    }
  })

  it("skips a key that does not exist, and says which and what there is", async () => {
    const result = (await list(["--fields", "id,status,parent"])) as Record<string, string[]>
    expect(result.tasks?.[0]).toEqual({ id: "busy", status: "in_progress" })
    expect(result.unknownFields).toEqual(["parent"])
    expect(result.knownFields).toContain("parentTaskId")
    expect(await list(["--fields", "id,status"])).not.toHaveProperty("unknownFields")
  })

  it("refuses a list in which no key exists, and names the valid ones", async () => {
    await expectApiError(() => list(["--fields", "stauts"]), "BAD_FLAG", /worktreePath/)
    await expectApiError(() => list(["--fields", ","]), "BAD_FLAG", /worktreePath/)
  })
})
