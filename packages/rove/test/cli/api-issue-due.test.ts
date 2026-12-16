import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { FakeClient, expectApiError, stubRuntime } from "./api-handler-fixtures.ts"

const board = {
  repoRoot: "/repo/x",
  exists: true,
  nextId: 6,
  skipped: 0,
  issues: [
    { id: 1, title: "Late", status: "open", created: "2026-10-01", body: "", due: "2026-12-01" },
    { id: 2, title: "Late but done", status: "done", created: "2026-10-01", body: "", due: "2026-12-01" },
    { id: 3, title: "Due today", status: "doing", created: "2026-10-01", body: "", due: "2026-12-16" },
    { id: 4, title: "Later", status: "hold", created: "2026-10-01", body: "", due: "2027-01-01" },
    { id: 5, title: "No date", status: "open", created: "2026-10-01", body: "" },
  ],
}

let prior: string | undefined
beforeEach(() => {
  prior = process.env.ROVE_ISSUES_TODAY
  process.env.ROVE_ISSUES_TODAY = "2026-12-16"
})
afterEach(() => {
  if (prior === undefined) Reflect.deleteProperty(process.env, "ROVE_ISSUES_TODAY")
  else process.env.ROVE_ISSUES_TODAY = prior
})

const mutateClient = () => new FakeClient({ "issue.mutate": () => ({ issues: [] }) })

describe("issue due dates from the shell", () => {
  it("issue-create --due sends the date with the new story", async () => {
    const client = mutateClient()
    await invokeVerb("issue-create", ["--repo", "/repo/x", "--title", "Bug", "--due", "2026-12-24"], {
      client,
      runtime: stubRuntime(),
    })
    expect(client.requests[0]?.payload).toMatchObject({ op: { type: "create", title: "Bug", due: "2026-12-24" } })
  })

  it("issue-update --due sets a date, and --due none clears it", async () => {
    const client = mutateClient()
    await invokeVerb("issue-update", ["--repo", "/repo/x", "--id", "7", "--due", "2027-01-02"], {
      client,
      runtime: stubRuntime(),
    })
    await invokeVerb("issue-update", ["--repo", "/repo/x", "--id", "7", "--due", "none"], {
      client,
      runtime: stubRuntime(),
    })
    expect(client.requests.map((r) => (r.payload as { op: unknown }).op)).toMatchObject([
      { type: "update", id: 7, due: "2027-01-02" },
      { type: "update", id: 7, due: null },
    ])
  })

  it("rejects a date that is not on the calendar before asking the daemon", async () => {
    const client = mutateClient()
    await expectApiError(
      () =>
        invokeVerb("issue-update", ["--repo", "/repo/x", "--id", "7", "--due", "2026-13-01"], {
          client,
          runtime: stubRuntime(),
        }),
      "BAD_FLAG",
    )
    await expectApiError(
      () =>
        invokeVerb("issue-create", ["--repo", "/repo/x", "--title", "Bug", "--due", "none"], {
          client,
          runtime: stubRuntime(),
        }),
      "BAD_FLAG",
    )
    expect(client.requests).toEqual([])
  })

  it("issue-list --overdue keeps only unfinished stories due before today", async () => {
    const client = new FakeClient({ "issue.list": () => board })
    const result = (await invokeVerb("issue-list", ["--repo", "/repo/x", "--overdue"], {
      client,
      runtime: stubRuntime(),
    })) as typeof board
    expect(result.issues.map((i) => i.id)).toEqual([1])
    expect(result.nextId).toBe(6)
  })
})
