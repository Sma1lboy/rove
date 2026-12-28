import { describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, join } from "node:path"
import { patchStateFile } from "@sma1lboy/rove-core/state/store.ts"
import { AREA_OPS } from "../src/ops/index.ts"
import { taskOpDeps } from "../src/ops/tasks/tasks-shared.ts"
import { TASK_OPS } from "../src/ops/tasks/tasks.ts"
import { REPO, T, fakeApi, isolateTaskOpDeps, refused, run } from "./task-ops-harness.ts"

isolateTaskOpDeps()

async function inEmptyHome(body: (home: string) => Promise<void>): Promise<void> {
  const home = mkdtempSync(join(tmpdir(), "rove-task-read-"))
  const { ROVE_HOME_DIR: before, PATH: path } = process.env
  process.env.ROVE_HOME_DIR = home
  try {
    await body(home)
  } finally {
    if (before === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
    else process.env.ROVE_HOME_DIR = before
    process.env.PATH = path
    rmSync(home, { recursive: true, force: true })
  }
}

describe("engine.models", () => {
  test("a CLI that listed nothing before its sign-in is asked again, and then its list is kept", () =>
    inEmptyHome(async (home) => {
      const says = (body: string) =>
        writeFileSync(join(home, "opencode"), `#!/bin/sh\n[ -f "${home}/signed-in" ] && ${body}\nexit 0\n`, {
          mode: 0o755,
        })
      says("echo acme/one")
      process.env.PATH = `${home}${delimiter}${process.env.PATH}`
      const models = async () => (await run("engine.models", { engine: "opencode" })).result
      expect(await models()).toEqual({ models: [] })
      writeFileSync(join(home, "signed-in"), "")
      expect(await models()).toEqual({ models: [{ id: "acme/one" }] })
      rmSync(join(home, "signed-in"))
      expect(await models()).toEqual({ models: [{ id: "acme/one" }] })
      expect((await run("engine.models", { engine: "cursor" })).result).toEqual({ models: null })
      await refused("engine.models", { engine: "nope" })
    }))
})

describe("op table", () => {
  test("only these are destructive, and every one is served from the merged area table", () => {
    expect(
      Object.entries(TASK_OPS)
        .filter(([, s]) => s.destructive)
        .map(([n]) => n)
        .sort(),
    ).toEqual(["notes.delete", "project.forget", "task.deleteFar", "task.removeWorktree"])
    expect(Object.keys(TASK_OPS).filter((n) => AREA_OPS[n] !== TASK_OPS[n])).toEqual([])
  })

  test.each(["task.get", "task.info", "repo.branches", "notes.list", "worktree.adoptable", "worktree.legacyAdopted"])(
    "%s is a read",
    (n) => {
      expect(TASK_OPS[n]?.kind).toBe("read")
    },
  )
})

describe("worktree.legacyAdopted", () => {
  test("lists the leftover rows with only what the prompt needs", async () => {
    const { result } = await run(
      "worktree.legacyAdopted",
      {},
      {
        "worktree.legacyAdopted": {
          tasks: [{ id: T, title: "a", repo: REPO, worktreePath: "/w/a", status: "backlog", prompt: "secret" }],
        },
      },
    )
    expect(result).toEqual({ tasks: [{ id: T, title: "a", repo: REPO, worktreePath: "/w/a" }] })
  })
})

describe("task.get", () => {
  test("maps the daemon task: vendor→engine, modelEffort→effort, prStatus→pr", async () => {
    const { result, calls } = await run(
      "task.get",
      { taskId: T },
      {
        "get-task": {
          task: {
            id: T,
            title: "t",
            repo: REPO,
            branch: "b",
            worktreePath: "/w",
            kind: "task",
            status: "in_review",
            pinned: true,
            vendor: "claude",
            command: "claude --x",
            model: "opus",
            modelEffort: "high",
            prompt: "do it",
            baseRef: "main",
            groupId: "g",
            createdAt: "c",
            updatedAt: "u",
            prStatus: {
              number: 3,
              url: "u",
              lifecycle: "open",
              checkState: "passing",
              mergeable: "MERGEABLE",
              baseRef: "main",
            },
            report: { at: "r" },
          },
        },
      },
    )
    expect(calls[0]).toEqual({ verb: "get-task", argv: [`--task-id=${T}`] })
    expect(result).toEqual({
      task: {
        id: T,
        title: "t",
        repo: REPO,
        branch: "b",
        worktreePath: "/w",
        kind: "task",
        status: "in_review",
        pinned: true,
        engine: "claude",
        command: "claude --x",
        model: "opus",
        effort: "high",
        prompt: "do it",
        baseRef: "main",
        groupId: "g",
        createdAt: "c",
        updatedAt: "u",
        pr: { number: 3, url: "u", lifecycle: "open", checkState: "passing", mergeable: "MERGEABLE", baseRef: "main" },
        report: { summary: "", at: "r" },
      },
    })
  })

  test("a preset task reports the preset as its engine, not the protocol it speaks", () =>
    inEmptyHome(async () => {
      patchStateFile({ customEngineIds: ["claudecpa"], "engineProtocol.claudecpa": "claude" })
      const task = { id: T, title: "t", repo: REPO, branch: "", worktreePath: "", status: "backlog" }
      const { result } = await run(
        "task.get",
        { taskId: T },
        { "get-task": { task: { ...task, vendor: "claude", command: "claudecpa" } } },
      )
      expect(result).toMatchObject({ task: { engine: "claudecpa", command: "claudecpa" } })
    }))

  test("optional fields stay absent", async () => {
    const { result } = await run(
      "task.get",
      { taskId: T },
      {
        "get-task": {
          task: {
            id: T,
            title: "t",
            repo: REPO,
            branch: "b",
            worktreePath: "",
            status: "backlog",
            createdAt: "c",
            updatedAt: "u",
          },
        },
      },
    )
    expect(result).toEqual({
      task: {
        id: T,
        title: "t",
        repo: REPO,
        branch: "b",
        worktreePath: "",
        kind: "task",
        status: "backlog",
        pinned: false,
        createdAt: "c",
        updatedAt: "u",
      },
    })
  })

  test("refuses a flag-shaped id", async () => {
    await refused("task.get", { taskId: "--force" })
  })
})

describe("task.info", () => {
  const row = {
    taskId: T,
    running: true,
    activity: { state: "running", at: "x", forMs: 5 },
    changes: null,
    base: { baseRef: "main", ahead: 2, behind: 0, diff: null },
    tabs: [
      { id: "tab-1", kind: "engine", alive: true, exit: null, title: "x" },
      {
        id: "tab-2",
        kind: "engine",
        alive: false,
        exit: { code: 1, signal: null, at: "t", layer: "pty", tail: ["a", "b".repeat(3000)] },
      },
    ],
  }

  test("trims the first collect row; tail keeps the last 2000 chars; null changes stays null", async () => {
    const { result, calls } = await run("task.info", { taskId: T }, { collect: { tasks: [row] } })
    expect(calls).toEqual([{ verb: "collect", argv: [`--task-ids=${T}`] }])
    const r = result as { tabs: Array<Record<string, unknown>> } & Record<string, unknown>
    expect(r.changes).toBeNull()
    expect(r.activity).toEqual({ state: "running", forMs: 5 })
    expect(r.base).toEqual({ baseRef: "main", ahead: 2, behind: 0 })
    expect(r.tabs[0]).toEqual({ id: "tab-1", kind: "engine", alive: true })
    expect(r.tabs[1]).toEqual({
      id: "tab-2",
      kind: "engine",
      alive: false,
      exit: { code: 1, signal: null, cause: "pty" },
      tail: `\n${"b".repeat(3000)}`.slice(-2000),
    })
    expect(r.tabs[1]?.tail as string).toHaveLength(2000)
  })

  test("an unknown task is an error, not an empty result", async () => {
    const { api } = fakeApi({ collect: { tasks: [] } })
    await expect(TASK_OPS["task.info"]?.run({ taskId: T }, { api })).rejects.toMatchObject({ code: "NOT_FOUND" })
  })
})

describe("repo-scoped reads", () => {
  test("repo.branches serves a known repo through the git helpers", async () => {
    taskOpDeps.listLocalBranches = (r) => (r === REPO ? ["main", "dev"] : [])
    taskOpDeps.getCurrentBranch = () => "dev"
    const { result, calls } = await run("repo.branches", { repo: REPO })
    expect(result).toEqual({ branches: ["main", "dev"], current: "dev" })
    expect(calls).toEqual([{ rpc: "task.list", payload: { fields: ["repo"] } }])
  })

  test("a saved project counts as known even with no tasks", async () => {
    taskOpDeps.savedRepos = () => ["/work/saved"]
    taskOpDeps.listLocalBranches = () => ["main"]
    taskOpDeps.getCurrentBranch = () => null
    const { result } = await run("repo.branches", { repo: "/work/saved" })
    expect(result).toEqual({ branches: ["main"], current: null })
  })

  test.each(["repo.branches", "notes.list", "worktree.adoptable", "project.forget"])(
    "%s refuses an unknown, relative or flag-shaped repo",
    async (op) => {
      await refused(op, { repo: "/etc" })
      await refused(op, { repo: "payments-api" })
      await refused(op, { repo: "--force" })
    },
  )

  test("notes.delete refuses an unknown repo", async () => {
    await refused("notes.delete", { repo: "/etc", id: 1 })
  })

  test("notes.list wraps note-list", async () => {
    const { result, calls } = await run(
      "notes.list",
      { repo: REPO },
      { "note-list": { notes: [{ id: 4, text: "x", at: 1 }] } },
    )
    expect(calls.at(-1)).toEqual({ verb: "note-list", argv: [`--repo=${REPO}`] })
    expect(result).toEqual({ notes: [{ id: 4, text: "x", at: 1 }] })
  })

  test("worktree.adoptable wraps the discover RPC", async () => {
    const { result, calls } = await run(
      "worktree.adoptable",
      { repo: REPO },
      { "worktree.discoverAdoptable": { worktrees: [{ path: "/w/a", branch: "a" }], unreadable: ["/w/x"] } },
    )
    expect(calls.at(-1)).toEqual({ rpc: "worktree.discoverAdoptable", payload: { repo: REPO } })
    expect(result).toEqual({ worktrees: [{ path: "/w/a", branch: "a" }], unreadable: ["/w/x"] })
  })
})
