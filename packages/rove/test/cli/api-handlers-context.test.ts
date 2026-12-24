import { resolve } from "node:path"
import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { type ContextPayload, buildContext, renderContext } from "@sma1lboy/rove-api/cli/api/tabs/context-view.ts"
import type { AttentionInboxItem } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { describe, expect, it } from "vitest"
import { FakeClient, stubRuntime, taskFixture } from "./api-handler-fixtures.ts"

const NOW = 1_800_000_000_000
const REPO = resolve("/repo/x")
const OTHER = resolve("/repo/y")

function serialized(over: Record<string, unknown> = {}): SerializedTask {
  return taskFixture({ kind: "task", ...over }) as unknown as SerializedTask
}

function base(over: Partial<Parameters<typeof buildContext>[0]> = {}): ContextPayload {
  return buildContext({
    repo: "/repo/x",
    tasks: [],
    activity: null,
    liveTaskIds: null,
    attention: [],
    gates: [],
    notes: [],
    now: NOW,
    limit: 20,
    ...over,
  })
}

describe("buildContext", () => {
  it("sorts by derived rank so the first row is what needs a person next", () => {
    const payload = base({
      tasks: [
        serialized({ id: "busy" }),
        serialized({ id: "blocked" }),
        serialized({ id: "quiet" }),
        serialized({
          id: "approved",
          prStatus: { provider: "github", lifecycle: "open", checkState: "passing", reviewDecision: "APPROVED" },
        }),
      ],
      activity: {
        busy: { state: "running", at: NOW - 1_000 },
        blocked: { state: "permission_needed", at: NOW - 5_000 },
        quiet: { state: "idle", at: NOW - 900_000 },
        approved: { state: "idle", at: NOW - 60_000 },
      },
    })
    expect(payload.tasks.map((t) => [t.taskId, t.group])).toEqual([
      ["blocked", "waiting-on-you"],
      ["approved", "landing"],
      ["busy", "working"],
      ["quiet", "idle"],
    ])
  })

  it("answers unknown, never idle, when the activity registry could not be read", () => {
    const payload = base({ tasks: [serialized({ id: "t1" })], activity: null })
    expect(payload.tasks[0]?.group).toBe("unknown")
    expect(payload.tasks[0]?.activity).toBeNull()
  })

  it("drops the quiet tail at --limit and says how many", () => {
    const payload = base({
      tasks: [serialized({ id: "a" }), serialized({ id: "b" }), serialized({ id: "c" })],
      activity: {
        a: { state: "permission_needed", at: NOW },
        b: { state: "idle", at: NOW },
        c: { state: "idle", at: NOW },
      },
      limit: 1,
    })
    expect(payload.tasks.map((t) => t.taskId)).toEqual(["a"])
    expect(payload.omittedTasks).toBe(2)
  })

  it("carries the CI observation and the worker's claim side by side", () => {
    const payload = base({
      tasks: [
        serialized({
          id: "t1",
          prStatus: { provider: "github", lifecycle: "open", checkState: "failing", number: 921 },
          report: { branch: "fix/auth", summary: "done", pr: 921, at: new Date(NOW).toISOString() },
        }),
      ],
      activity: { t1: { state: "idle", at: NOW } },
    })
    expect(payload.tasks[0]).toMatchObject({ checkState: "failing", pr: 921, group: "ready-for-review" })
    expect(payload.tasks[0]?.report?.summary).toBe("done")
  })

  it("a failing PR in an extra repo dominates the row's CI state and PR number", () => {
    const payload = base({
      tasks: [
        serialized({
          id: "t1",
          prStatus: { provider: "github", lifecycle: "open", checkState: "passing", number: 10 },
          extraRepos: [
            {
              name: "api",
              repo: "/api",
              branch: "b",
              worktreePath: "/wt/api",
              prStatus: { provider: "github", lifecycle: "open", checkState: "failing", number: 77 },
            },
          ],
        }),
      ],
      activity: { t1: { state: "idle", at: NOW } },
    })
    expect(payload.tasks[0]).toMatchObject({ checkState: "failing", pr: 77 })
  })
})

describe("renderContext", () => {
  const progress = { note: "running the e2e suite", at: new Date(NOW - 180_000).toISOString() }

  it("shows a worker's progress line and its age until the worker reports", () => {
    const quiet = renderContext(base({ tasks: [serialized({ id: "t1", progress })] }))
    expect(quiet).toContain("now: “running the e2e suite” 3m ago")
    const reported = renderContext(
      base({ tasks: [serialized({ id: "t1", progress, report: { summary: "suite green", at: progress.at } })] }),
    )
    expect(reported).toContain("“suite green”")
    expect(reported).not.toContain("e2e suite")
    const earlier = new Date(NOW - 600_000).toISOString()
    const nextRound = renderContext(
      base({ tasks: [serialized({ id: "t1", progress, report: { summary: "round one", at: earlier } })] }),
    )
    expect(nextRound).toContain("now: “running the e2e suite” 3m ago")
  })
})

describe("context handler", () => {
  const runtime = stubRuntime()

  function client(over: Record<string, () => unknown> = {}) {
    return new FakeClient({
      "task.list": () => ({
        tasks: [
          serialized({ id: "work", repo: REPO }),
          serialized({ id: "dir", kind: "dir", repo: REPO }),
          serialized({ id: "other", repo: OTHER }),
          serialized({
            id: "going",
            repo: REPO,
            deletion: { phase: "running", force: false, requestedAt: new Date(NOW).toISOString() },
          }),
        ],
      }),
      "debug.inspect": () => ({ activity: { tasks: { work: { state: "running", at: Date.now() } } } }),
      "attention.list": () => ({ items: [] as AttentionInboxItem[] }),
      "note.list": () => ({ notes: [] }),
      ...over,
    })
  }

  it("includes only this repo's live worktree tasks", async () => {
    const result = (await invokeVerb("context", ["--repo", REPO], { client: client(), runtime })) as ContextPayload
    expect(result.tasks.map((t) => t.taskId)).toEqual(["work"])
    expect(result.repo).toBe(REPO)
  })

  it("scopes the inbox to this repo but keeps routine episodes, which have no repo", async () => {
    const items = [
      { taskId: "work", tabId: "tab-1", state: "permission_needed", unread: true, at: NOW },
      { taskId: "other", tabId: "tab-1", state: "error", unread: true, at: NOW },
      { taskId: null, tabId: null, state: "routine_failed", unread: true, at: NOW },
    ] as AttentionInboxItem[]
    const result = (await invokeVerb("context", ["--repo", REPO], {
      client: client({ "attention.list": () => ({ items }) }),
      runtime,
    })) as ContextPayload
    expect(result.attention.map((i) => i.taskId)).toEqual(["work", null])
  })

  it("lists this repo's open decisions once: as gates, not also as inbox rows", async () => {
    const gate = (id: string, taskId: string) => ({ id, taskId, question: `q ${id}`, options: [], status: "open" })
    const items = [
      {
        taskId: "work",
        tabId: "tab-1",
        state: "decision_needed",
        unread: true,
        at: NOW,
        detail: { gate: { id: "g-1" } },
      },
    ] as unknown as AttentionInboxItem[]
    const result = (await invokeVerb("context", ["--repo", REPO], {
      client: client({
        "attention.list": () => ({ items }),
        "gate.list": () => ({ gates: [gate("g-1", "work"), gate("g-2", "other")] }),
      }),
      runtime,
    })) as ContextPayload
    expect(result.gates.map((g) => g.id)).toEqual(["g-1"])
    expect(result.attention).toEqual([])
  })

  it("without --repo reads every workspace, so a bot in its home sees each open decision", async () => {
    const gate = (id: string, taskId: string) => ({ id, taskId, question: `q ${id}`, options: [], status: "open" })
    const result = (await invokeVerb("context", [], {
      client: client({ "gate.list": () => ({ gates: [gate("g-1", "work"), gate("g-2", "other")] }) }),
      runtime,
    })) as ContextPayload
    expect(result.repo).toBe("*")
    expect(result.tasks.map((t) => t.taskId).sort()).toEqual(["other", "work"])
    expect(result.gates.map((g) => g.id)).toEqual(["g-1", "g-2"])
  })

  it("keeps an inbox episode about a directory session, which the task list filters out", async () => {
    const items = [{ taskId: "dir", tabId: "tab-1", state: "error", unread: true, at: NOW }] as AttentionInboxItem[]
    const result = (await invokeVerb("context", ["--repo", REPO], {
      client: client({ "attention.list": () => ({ items }) }),
      runtime,
    })) as ContextPayload
    expect(result.attention).toHaveLength(1)
  })

  it("degrades a failed side read to an empty section instead of failing the verb", async () => {
    const result = (await invokeVerb("context", ["--repo", REPO], {
      client: client({
        "attention.list": () => {
          throw new Error("no such handler")
        },
        "note.list": () => {
          throw new Error("nope")
        },
      }),
      runtime,
    })) as ContextPayload
    expect(result.attention).toEqual([])
    expect(result.notes).toEqual([])
    expect(result.tasks).toHaveLength(1)
  })

  it("returns { text } and nothing else under --text", async () => {
    const result = (await invokeVerb("context", ["--repo", REPO, "--text"], {
      client: client(),
      runtime,
    })) as { text: string }
    expect(Object.keys(result)).toEqual(["text"])
    expect(result.text).toContain(`repo ${REPO}`)
  })

  it("disbelieves a running claim when the pty host says the task owns nothing live", async () => {
    const result = (await invokeVerb("context", ["--repo", REPO], {
      client: client(),
      runtime: stubRuntime({ liveTaskIds: async () => new Set<string>() }),
    })) as ContextPayload
    expect(result.tasks[0]?.group).not.toBe("working")
  })

  describe("archived sessions", () => {
    const longAgo = Date.now() - 3_600_000
    const gate = { id: "g1", taskId: "shelved-dead", question: "q", options: [], status: "open" }
    const tabless = stubRuntime({ liveTaskIds: async () => new Set(["blocked"]) })
    const archivedClient = (archived: boolean) =>
      client({
        "task.list": () => ({
          tasks: [
            serialized({ id: "shelved-dead", title: "Shelved dead engine", repo: REPO, archived }),
            serialized({ id: "shelved-idle", title: "Shelved idle tabless", repo: OTHER, archived }),
            serialized({ id: "abandoned", title: "Abandoned unarchived", repo: REPO }),
            serialized({ id: "blocked", title: "Blocked on permission", repo: REPO }),
          ],
        }),
        "debug.inspect": () => ({
          activity: {
            tasks: {
              "shelved-dead": { state: "dead", at: longAgo },
              "shelved-idle": { state: "idle", at: longAgo },
              abandoned: { state: "idle", at: longAgo },
              blocked: { state: "permission_needed", at: Date.now() - 600_000 },
            },
          },
        }),
        "gate.list": () => ({ gates: [gate] }),
      })

    it("leave the rows, the --limit count and the text, but keep their open gates", async () => {
      for (const scope of [["--repo", REPO], []]) {
        const result = (await invokeVerb("context", [...scope, "--limit", "2"], {
          client: archivedClient(true),
          runtime: tabless,
        })) as ContextPayload
        expect(result.tasks.map((t) => [t.taskId, t.group])).toEqual([
          ["blocked", "waiting-on-you"],
          ["abandoned", "waiting-on-you"],
        ])
        expect(result.omittedTasks).toBeUndefined()
        expect(result.gates.map((g) => g.id)).toEqual(["g1"])
        const { text } = (await invokeVerb("context", [...scope, "--limit", "2", "--text"], {
          client: archivedClient(true),
          runtime: tabless,
        })) as { text: string }
        expect(text).toContain("Blocked on permission")
        expect(text).toContain("Abandoned unarchived")
        expect(text).not.toContain("Shelved")
      }
    })

    it("come back as soon as they are unarchived", async () => {
      const result = (await invokeVerb("context", [], {
        client: archivedClient(false),
        runtime: tabless,
      })) as ContextPayload
      expect(
        result.tasks
          .filter((t) => t.group === "waiting-on-you")
          .map((t) => t.taskId)
          .sort(),
      ).toEqual(["abandoned", "blocked", "shelved-dead", "shelved-idle"])
    })
  })

  it("keeps believing it when the pty host could not be asked", async () => {
    const result = (await invokeVerb("context", ["--repo", REPO], {
      client: client(),
      runtime: stubRuntime({ liveTaskIds: async () => null }),
    })) as ContextPayload
    expect(result.tasks[0]?.group).toBe("working")
  })
})
