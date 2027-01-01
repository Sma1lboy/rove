import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import {
  type MoveHost,
  type TaskView,
  type TranscriptLocator,
  checkMovable,
  moveSession,
} from "@sma1lboy/rove-core/machines/session-move.ts"
import { afterEach, beforeEach, describe, expect, test } from "vitest"

const ENV = { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" }

let root: string
const sh = (cwd: string, ...argv: string[]) => {
  const res = spawnSync(argv[0] ?? "", argv.slice(1), { cwd, env: { ...process.env, ...ENV }, encoding: "utf8" })
  if (res.status !== 0) throw new Error(`${argv.join(" ")}: ${res.stderr}`)
  return res.stdout.trim()
}

const locate: TranscriptLocator = (_vendor, sessionId, worktree, home) =>
  join(home, "transcripts", basename(worktree), `${sessionId}.jsonl`)

interface FakeHost extends MoveHost {
  readonly calls: Array<[string, Record<string, unknown>]>
  readonly home: string
}

function host(name: string, handlers: Record<string, (params: Record<string, unknown>) => unknown> = {}): FakeHost {
  const home = join(root, `${name}-home`)
  mkdirSync(home, { recursive: true })
  const calls: Array<[string, Record<string, unknown>]> = []
  return {
    name,
    home,
    calls,
    run: (argv, input) => {
      const res = spawnSync(argv[0] ?? "", argv.slice(1), { input, env: { ...process.env, ...ENV, HOME: home } })
      return { status: res.status ?? 1, stdout: res.stdout, stderr: res.stderr.toString() }
    },
    api: async <T>(verb: string, params: Record<string, unknown>) => {
      calls.push([verb, params])
      const handler = handlers[verb]
      if (!handler) throw new Error(`unexpected verb ${verb}`)
      return handler(params) as T
    },
    rpc: async <T>(method: string, payload: Record<string, unknown>) => {
      calls.push([method, payload])
      return undefined as T
    },
  }
}

function task(overrides: Partial<TaskView["task"]> = {}, running: boolean | null = false): TaskView {
  return {
    task: { id: "T1", title: "fix it", kind: "task", branch: "feat/x", worktreePath: "/w", ...overrides },
    running,
    tabs: [{ id: "tab-1", kind: "engine", vendor: "claude", sessionId: "S1" }],
  }
}

let source: FakeHost
let addWorktreeAt: string

function targetHost(opts: { addRef?: string } = {}): FakeHost {
  return host("narwhal", {
    "repo-match": () => ({ repo: join(root, "dst") }),
    add: (params) => {
      const branch = String(params.branch)
      sh(join(root, "dst"), "git", "worktree", "add", addWorktreeAt, opts.addRef ?? branch)
      return { taskId: "R1", worktreePath: addWorktreeAt }
    },
    delete: () => {
      sh(join(root, "dst"), "git", "worktree", "remove", "--force", addWorktreeAt)
      return {}
    },
  })
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "rove-move-"))
  addWorktreeAt = join(root, "dst-wt")
  sh(root, "git", "init", "-q", "--bare", "-b", "main", "origin.git")
  sh(root, "git", "clone", "-q", join(root, "origin.git"), "src")
  const src = join(root, "src")
  writeFileSync(join(src, "keep.txt"), "base\n")
  writeFileSync(join(src, "gone.txt"), "bye\n")
  sh(src, "git", "add", "-A")
  sh(src, "git", "commit", "-qm", "base")
  sh(src, "git", "push", "-q", "origin", "HEAD:main")
  sh(root, "git", "clone", "-q", join(root, "origin.git"), "dst")
  sh(src, "git", "worktree", "add", "-q", "-b", "feat/x", join(root, "src-wt"))
  const wt = join(root, "src-wt")
  writeFileSync(join(wt, "committed.txt"), "unpushed\n")
  sh(wt, "git", "add", "-A")
  sh(wt, "git", "commit", "-qm", "unpushed work")
  writeFileSync(join(wt, "keep.txt"), "edited\n")
  rmSync(join(wt, "gone.txt"))
  writeFileSync(join(wt, "new.txt"), "untracked\n")
  source = host("local", { "get-task": () => task({ worktreePath: wt }), delete: () => ({}) })
  mkdirSync(join(source.home, "transcripts", "src-wt"), { recursive: true })
  writeFileSync(join(source.home, "transcripts", "src-wt", "S1.jsonl"), '{"turn":1}\n')
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

describe("session-move preconditions", () => {
  test.each([
    ["TASK_RUNNING", task({}, true), "narwhal"],
    ["TASK_STATE_UNKNOWN", task({}, null), "narwhal"],
    ["MULTI_REPO_UNSUPPORTED", task({ extraRepos: [{}] }), "narwhal"],
    ["TASK_NOT_MOVABLE", task({ kind: "dir" }), "narwhal"],
    ["TASK_NOT_MOVABLE", task({ repo: "ssh://dev@far.test/srv/app" }), "narwhal"],
    ["SAME_MACHINE", task(), "local"],
  ])("refuses with %s", (code, view, to) => {
    expect(() => checkMovable(view, "local", to)).toThrow(expect.objectContaining({ code }))
  })
})

describe("session-move", () => {
  test("dry run reports the plan and touches neither side", async () => {
    const target = targetHost()
    const result = await moveSession({ taskId: "T1", from: source, to: target, dryRun: true, locateTranscript: locate })
    expect(result).toMatchObject({ dryRun: true, branch: "feat/x", commits: 1, changedFiles: 3, transcriptFound: true })
    expect(target.calls.map(([verb]) => verb)).toEqual(["repo-match"])
    expect(sh(join(root, "dst"), "git", "branch", "--list", "feat/x")).toBe("")
  })

  test("moves commits, uncommitted edits and the transcript, and keeps the source", async () => {
    const target = targetHost()
    const before = sh(join(root, "src-wt"), "git", "status", "--porcelain")
    const result = await moveSession({ taskId: "T1", from: source, to: target, locateTranscript: locate })

    expect(result).toMatchObject({ targetTaskId: "R1", transcriptMoved: true, sourceDeleted: false })
    const wt = join(root, "dst-wt")
    expect(readFileSync(join(wt, "committed.txt"), "utf8")).toBe("unpushed\n")
    expect(readFileSync(join(wt, "keep.txt"), "utf8")).toBe("edited\n")
    expect(readFileSync(join(wt, "new.txt"), "utf8")).toBe("untracked\n")
    expect(existsSync(join(wt, "gone.txt"))).toBe(false)
    expect(sh(wt, "git", "log", "-1", "--format=%s")).toBe("unpushed work")
    expect(readFileSync(join(target.home, "transcripts", "dst-wt", "S1.jsonl"), "utf8")).toBe('{"turn":1}\n')
    expect(target.calls).toContainEqual([
      "tabs.apply",
      expect.objectContaining({ taskId: "R1", ops: [expect.objectContaining({ op: "seed" })] }),
    ])
    expect(sh(join(root, "src-wt"), "git", "status", "--porcelain")).toBe(before)
    expect(sh(join(root, "src"), "git", "for-each-ref", "refs/rove")).toBe("")
    expect(source.calls.map(([verb]) => verb)).toEqual(["get-task"])
  })

  test("a target that does not match deletes only the target task", async () => {
    const target = targetHost({ addRef: "origin/main" })
    const run = moveSession({ taskId: "T1", from: source, to: target, deleteSource: true, locateTranscript: locate })

    await expect(run).rejects.toMatchObject({ code: "MOVE_VERIFY_FAILED" })
    expect(target.calls).toContainEqual(["delete", expect.objectContaining({ "task-id": "R1" })])
    expect(source.calls.map(([verb]) => verb)).toEqual(["get-task"])
  })

  test("a move that failed can be tried again", async () => {
    const move = (to: FakeHost) => moveSession({ taskId: "T1", from: source, to, locateTranscript: locate })
    await expect(move(targetHost({ addRef: "origin/main" }))).rejects.toMatchObject({ code: "MOVE_VERIFY_FAILED" })
    expect(await move(targetHost())).toMatchObject({ targetTaskId: "R1", changedFiles: 3 })
  })

  test("work moves whatever part of it is staged", async () => {
    const wt = join(root, "src-wt")
    sh(wt, "git", "mv", "committed.txt", "renamed.txt")
    writeFileSync(join(wt, "brief.txt"), "added, then deleted\n")
    sh(wt, "git", "add", "brief.txt")
    rmSync(join(wt, "brief.txt"))
    sh(wt, "git", "rm", "-q", "--cached", "-f", "keep.txt")
    await moveSession({ taskId: "T1", from: source, to: targetHost(), locateTranscript: locate })
    const moved = join(root, "dst-wt")
    expect(readFileSync(join(moved, "renamed.txt"), "utf8")).toBe("unpushed\n")
    expect(readFileSync(join(moved, "keep.txt"), "utf8")).toBe("edited\n")
    expect(["committed.txt", "brief.txt"].filter((name) => existsSync(join(moved, name)))).toEqual([])
  })

  test("without a transcript the move still lands and --delete-source removes the source", async () => {
    const target = targetHost()
    const result = await moveSession({
      taskId: "T1",
      from: source,
      to: target,
      deleteSource: true,
      locateTranscript: () => null,
    })

    expect(result).toMatchObject({ transcriptFound: false, transcriptMoved: false, sourceDeleted: true })
    expect(target.calls.map(([verb]) => verb)).not.toContain("tabs.apply")
    expect(source.calls).toContainEqual(["delete", expect.objectContaining({ "task-id": "T1" })])
  })

  test("an existing branch on the target is refused before anything moves", async () => {
    sh(join(root, "dst"), "git", "branch", "feat/x")
    const target = targetHost()

    await expect(
      moveSession({ taskId: "T1", from: source, to: target, locateTranscript: locate }),
    ).rejects.toMatchObject({ code: "BRANCH_EXISTS" })
    expect(target.calls.map(([verb]) => verb)).toEqual(["repo-match"])
  })
})
