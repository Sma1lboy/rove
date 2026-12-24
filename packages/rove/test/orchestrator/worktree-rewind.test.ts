import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { type ExecOpts, LocalExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { type CheckpointDeps, listCheckpoints } from "@sma1lboy/rove-core/orchestrator/worktree/checkpoint.ts"
import { GitWorktreeManager } from "@sma1lboy/rove-core/orchestrator/worktree/manager.ts"
import { rewind } from "@sma1lboy/rove-core/orchestrator/worktree/rewind/rewind.ts"
import type { RewindPlan } from "@sma1lboy/rove-daemon/daemon/contracts/checkpoint-contracts.ts"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

let tmpRoot: string
let wt: string
const TASK = "task-rewind"
const mgr = new GitWorktreeManager()

vi.setConfig({ testTimeout: 30_000 })

function git(cwd: string, ...args: string[]): string {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" })
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr}`)
  return r.stdout
}

const put = (rel: string, content: string): void => {
  fs.mkdirSync(path.dirname(path.join(wt, rel)), { recursive: true })
  fs.writeFileSync(path.join(wt, rel), content)
}
const read = (rel: string): string => fs.readFileSync(path.join(wt, rel), "utf8")
const has = (rel: string): boolean => fs.existsSync(path.join(wt, rel))

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "rove-rewind-"))
  const repo = path.join(tmpRoot, "repo")
  fs.mkdirSync(repo)
  git(repo, "init", "-q", ".")
  git(repo, "config", "user.email", "test@example.com")
  git(repo, "config", "user.name", "Test")
  fs.writeFileSync(path.join(repo, "a.txt"), "a0\n")
  fs.writeFileSync(path.join(repo, "b.txt"), "b0\n")
  git(repo, "add", "-A")
  git(repo, "commit", "-qm", "init")
  wt = path.join(tmpRoot, "wt")
  git(repo, "worktree", "add", "-q", wt, "-b", "feature")
})

afterEach(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true })
})

describe("a whole-tree rewind", () => {
  test("undoing it brings back what was staged, not only what was on disk", async () => {
    await mgr.takeCheckpoint(wt, TASK)
    put("a.txt", "staged\n")
    git(wt, "add", "a.txt")
    put("a.txt", "on disk\n")

    const { undo } = await mgr.rewindToCheckpoint(wt, TASK, 1)
    expect(read("a.txt")).toBe("a0\n")
    await mgr.rewindToCheckpoint(wt, TASK, undo.n)

    expect(read("a.txt")).toBe("on disk\n")
    expect(git(wt, "show", ":a.txt")).toBe("staged\n")
  })

  test("a file ignored since the checkpoint is never lost", async () => {
    put("local.env", "old\n")
    await mgr.takeCheckpoint(wt, TASK)
    put(".gitignore", "local.env\n")
    put("local.env", "secret typed later\n")

    const { undo } = await mgr.rewindToCheckpoint(wt, TASK, 1)
    await mgr.rewindToCheckpoint(wt, TASK, undo.n)

    expect(read("local.env")).toBe("secret typed later\n")
    expect(has(".gitignore")).toBe(true)
  })
})

const ME = "t1::tab-1"
const OTHER = "t2::tab-1"
const start = (who = ME, by: string[] = []) => mgr.takeCheckpoint(wt, TASK, { kind: "start", who, by })
const end = (by: string[] = [ME]) => mgr.takeCheckpoint(wt, TASK, { by })
const owners = (plan: RewindPlan) => Object.fromEntries(plan.files.map((f) => [f.path, f.owner]))
const state = () => ({
  files: Object.fromEntries(
    git(wt, "ls-files", "-co")
      .split("\n")
      .filter((f) => f && has(f))
      .sort()
      .map((f) => [f, read(f)]),
  ),
  staged: git(wt, "ls-files", "-s"),
  head: git(wt, "rev-parse", "HEAD"),
})

describe("going back to before one of my messages", () => {
  test("takes back my edits, new files and deletions, and undo returns every one of them", async () => {
    put("notes/untracked.txt", "mine before\n")
    await start()
    put("a.txt", "agent\n")
    put("notes/untracked.txt", "agent\n")
    put("new/file.txt", "agent\n")
    fs.rmSync(path.join(wt, "b.txt"))
    git(wt, "add", "new/file.txt")
    await end()
    const before = state()

    const { undo } = await mgr.rewindToCheckpoint(wt, TASK, { to: 1, who: ME, running: [] })
    expect(read("a.txt")).toBe("a0\n")
    expect(read("b.txt")).toBe("b0\n")
    expect(read("notes/untracked.txt")).toBe("mine before\n")
    expect(has("new")).toBe(false)

    const back = await mgr.rewindToCheckpoint(wt, TASK, { to: undo.n, undo: true, who: ME, running: [] })
    expect(state()).toEqual(before)
    await mgr.rewindToCheckpoint(wt, TASK, { to: back.undo.n, undo: true, who: ME, running: [] })
    expect(read("a.txt")).toBe("a0\n")
  })

  test("points out files edited by hand: kept when only a person touched them, listed when both did", async () => {
    await start()
    put("a.txt", "agent\n")
    put("agent.txt", "agent\n")
    await end()
    put("a.txt", "agent, then a person\n")
    put("person.txt", "person\n")

    const plan = await mgr.planRewind(wt, TASK, { to: 1, who: ME, running: [] })
    expect(owners(plan)).toEqual({ "a.txt": "mixed", "agent.txt": "mine", "person.txt": "hand" })

    const first = await mgr.rewindToCheckpoint(wt, TASK, { to: 1, who: ME, running: [], expect: plan.token })
    expect(read("a.txt")).toBe("a0\n")
    expect(read("person.txt")).toBe("person\n")
    await mgr.rewindToCheckpoint(wt, TASK, { to: first.undo.n, undo: true, who: ME, running: [] })
    expect(read("a.txt")).toBe("agent, then a person\n")

    const all = await mgr.rewindToCheckpoint(wt, TASK, { to: 1, who: ME, running: [], includeHand: true })
    expect(has("person.txt")).toBe(false)
    await mgr.rewindToCheckpoint(wt, TASK, { to: all.undo.n, undo: true, who: ME, running: [] })
    expect(read("person.txt")).toBe("person\n")
  })

  test("a hand edit made after the preview stops it before anything changes", async () => {
    await start()
    put("a.txt", "agent\n")
    await end()
    const { token } = await mgr.planRewind(wt, TASK, { to: 1, who: ME, running: [] })
    put("a.txt", "a person, just now\n")
    await expect(mgr.rewindToCheckpoint(wt, TASK, { to: 1, who: ME, running: [], expect: token })).rejects.toThrow(
      /^PLAN_CHANGED:/,
    )
    expect(read("a.txt")).toBe("a person, just now\n")
  })

  test("in a shared folder, another session's files and unclear ones stay, before and after an undo", async () => {
    await start()
    put("mine.txt", "me\n")
    await start(OTHER, [ME])
    put("both-running.txt", "?\n")
    await end([ME, OTHER])
    put("a.txt", "other\n")
    await end([OTHER])
    put("unknown.txt", "?\n")
    await mgr.takeCheckpoint(wt, TASK)

    const req = { who: ME, running: [], shared: true }
    const plan = await mgr.planRewind(wt, TASK, { ...req, to: 1 })
    expect(owners(plan)).toEqual({
      "a.txt": "other",
      "both-running.txt": "other",
      "mine.txt": "mine",
      "unknown.txt": "other",
    })
    const { undo } = await mgr.rewindToCheckpoint(wt, TASK, { ...req, to: 1, includeHand: true })
    expect(has("mine.txt")).toBe(false)
    expect([read("a.txt"), read("both-running.txt"), read("unknown.txt")]).toEqual(["other\n", "?\n", "?\n"])

    put("a.txt", "other, later\n")
    put("mine.txt", "other took the name\n")
    await end([OTHER])
    await mgr.rewindToCheckpoint(wt, TASK, { ...req, to: undo.n, undo: true })
    expect(read("a.txt")).toBe("other, later\n")
    expect(read("mine.txt")).toBe("other took the name\n")
  })

  test("files ignored then or now are left where they are", async () => {
    put(".gitignore", "*.log\nsecret.env\n")
    put("secret.env", "typed by a person\n")
    put("src/code.ts", "code\n")
    put("src/run.log", "log\n")
    put("later.env", "old\n")
    await start()
    put(".gitignore", "*.log\nlater.env\n")
    put("later.env", "typed later\n")
    fs.rmSync(path.join(wt, "src/code.ts"))
    await end()

    const { undo } = await mgr.rewindToCheckpoint(wt, TASK, { to: 1, who: ME, running: [] })
    expect(read("secret.env")).toBe("typed by a person\n")
    expect(read("later.env")).toBe("typed later\n")
    expect(read("src/code.ts")).toBe("code\n")
    expect(read("src/run.log")).toBe("log\n")
    await mgr.rewindToCheckpoint(wt, TASK, { to: undo.n, undo: true, who: ME, running: [] })
    expect(read("later.env")).toBe("typed later\n")
    expect(has("src/code.ts")).toBe(false)
  })

  test("the ignore rules of folders below the root count too, those of then as well as now", async () => {
    put("sub/.gitignore", "*.db\n")
    put("sub/app.db", "typed by a person\n")
    await start()
    put("sub/.gitignore", "*.tmp\n")
    await end()
    const plan = await mgr.planRewind(wt, TASK, { to: 1, who: ME, running: [] })
    expect(owners(plan)).toEqual({ "sub/.gitignore": "mine", "sub/app.db": "ignored" })
    await mgr.rewindToCheckpoint(wt, TASK, { to: 1, who: ME, running: [] })
    expect(read("sub/app.db")).toBe("typed by a person\n")
  })

  test("an ignored folder whose name differs only in case is not removed where the disk sees one name", async () => {
    put("Build", "a file\n")
    await start()
    fs.rmSync(path.join(wt, "Build"))
    put("build/deep/data.bin", "built\n")
    put(".gitignore", "build/\n")
    await end()
    await mgr.rewindToCheckpoint(wt, TASK, { to: 1, who: ME, running: [] })
    expect(read("build/deep/data.bin")).toBe("built\n")
  })

  test("a file whose name only changed case goes back, and undo returns it", async () => {
    put("Readme", "text\n")
    await start()
    fs.renameSync(path.join(wt, "Readme"), path.join(wt, "README"))
    await end()
    const names = () => fs.readdirSync(wt).filter((name) => /^readme$/i.test(name))
    const { undo } = await mgr.rewindToCheckpoint(wt, TASK, { to: 1, who: ME, running: [] })
    expect(names()).toEqual(["Readme"])
    await mgr.rewindToCheckpoint(wt, TASK, { to: undo.n, undo: true, who: ME, running: [] })
    expect(names()).toEqual(["README"])
  })

  test("before the first commit, undo brings back what was staged", async () => {
    git(wt, "switch", "-q", "--orphan", "empty")
    put("keep.txt", "before\n")
    await start()
    put("keep.txt", "staged\n")
    git(wt, "add", "keep.txt")
    put("keep.txt", "on disk\n")
    await end()
    const { undo } = await mgr.rewindToCheckpoint(wt, TASK, { to: 1, who: ME, running: [] })
    expect(read("keep.txt")).toBe("before\n")
    await mgr.rewindToCheckpoint(wt, TASK, { to: undo.n, undo: true, who: ME, running: [] })
    expect(read("keep.txt")).toBe("on disk\n")
    expect(git(wt, "show", ":keep.txt")).toBe("staged\n")
  })

  test("nobody is credited with changes from turns whose checkpoints are gone", async () => {
    await start()
    put("unclear.txt", "?\n")
    const lost = await end([OTHER])
    put("mine.txt", "me\n")
    await end()
    git(wt, "update-ref", "-d", lost.checkpoint.ref)
    const plan = await mgr.planRewind(wt, TASK, { to: 1, who: ME, running: [], shared: true })
    expect(owners(plan)).toEqual({ "unclear.txt": "other", "mine.txt": "other" })
  })

  test("an ignored folder standing where a file was is not removed", async () => {
    put("out", "a file\n")
    await start()
    fs.rmSync(path.join(wt, "out"))
    put("out/deep/data.bin", "built\n")
    put(".gitignore", "out/\n")
    await end()
    await mgr.rewindToCheckpoint(wt, TASK, { to: 1, who: ME, running: [] })
    expect(read("out/deep/data.bin")).toBe("built\n")
  })

  test("commits stay, and what a pull brought in is not taken back", async () => {
    const repo = path.join(tmpRoot, "repo")
    git(repo, "update-ref", "refs/remotes/origin/main", "HEAD")
    await start()
    put("agent.txt", "agent\n")
    git(wt, "add", "-A")
    git(wt, "commit", "-qm", "agent work")
    fs.writeFileSync(path.join(repo, "b.txt"), "from upstream\n")
    git(repo, "commit", "-qam", "upstream")
    git(repo, "update-ref", "refs/remotes/origin/main", "HEAD")
    git(wt, "merge", "-q", "--no-edit", "origin/main")
    await end()
    const head = git(wt, "rev-parse", "HEAD")

    const plan = await mgr.planRewind(wt, TASK, { to: 1, who: ME, running: [] })
    expect(owners(plan)).toEqual({ "agent.txt": "mine", "b.txt": "upstream" })
    expect([plan.commits, plan.pushed]).toEqual([3, 1])
    await mgr.rewindToCheckpoint(wt, TASK, { to: 1, who: ME, running: [] })
    expect(git(wt, "rev-parse", "HEAD")).toBe(head)
    expect(read("b.txt")).toBe("from upstream\n")
    expect(has("agent.txt")).toBe(false)
  })
})

describe("when a step fails half way", () => {
  const failing = (
    hit: (args: readonly string[], env?: Readonly<Record<string, string>>) => boolean,
  ): CheckpointDeps => {
    let failed = false
    return {
      runGit: async (exec, args, opts) => {
        const r = await exec.run(["git", ...args], { cwd: opts.cwd, env: opts.env })
        if (failed || !hit(args, opts.env)) return r
        failed = true
        return { stdout: "", stderr: "disk full", exitCode: 1 }
      },
    }
  }
  const onIndex = (env: Readonly<Record<string, string>> | undefined, end: string) =>
    env?.GIT_INDEX_FILE?.endsWith(end) === true
  const checksAside = (args: readonly string[]) => args[0] === "hash-object" && args.some((a) => a.includes("/out/"))
  const savesUndo = (args: readonly string[]) => args[0] === "commit-tree" && args.some((a) => a.includes("kind=undo"))

  test.each<[string, Parameters<typeof failing>[0]]>([
    ["choosing files", (args) => args[0] === "read-tree"],
    ["preparing files", (args) => args.includes("checkout-index")],
    ["saving the undo point", savesUndo],
    ["the staging area", (args, env) => args.includes("ls-files") && onIndex(env, "-copy")],
    ["saving the result", (args) => args[0] === "commit-tree" && args.some((a) => a.includes("kind=rewind"))],
  ])("%s: files and staging are as they were", async (_step, hit) => {
    await start()
    put("a.txt", "staged\n")
    git(wt, "add", "a.txt")
    put("a.txt", "agent\n")
    put("new/file.txt", "agent\n")
    fs.rmSync(path.join(wt, "b.txt"))
    await end()
    const before = state()
    await expect(rewind(failing(hit), new LocalExecHost(), wt, TASK, { to: 1, who: ME, running: [] })).rejects.toThrow(
      /^CHECKPOINT_FAILED:/,
    )
    expect(state()).toEqual(before)
    const ok = await mgr.rewindToCheckpoint(wt, TASK, { to: 1, who: ME, running: [] })
    expect(read("a.txt")).toBe("a0\n")
    await mgr.rewindToCheckpoint(wt, TASK, { to: ok.undo.n, undo: true, who: ME, running: [] })
    expect(state()).toEqual(before)
  })

  test("what another session saves while files are written is not taken for mine", async () => {
    await start()
    put("a.txt", "agent\n")
    await end()
    const deps: CheckpointDeps = {
      runGit: async (exec, args, opts) => {
        const r = await exec.run(["git", ...args], { cwd: opts.cwd, env: opts.env })
        if (checksAside(args)) put("b.txt", "other\n")
        return r
      },
    }
    const req = { who: ME, running: [OTHER], shared: true }
    const { undo } = await rewind(deps, new LocalExecHost(), wt, TASK, { ...req, to: 1 })
    const plan = await mgr.planRewind(wt, TASK, { ...req, to: undo.n, undo: true })
    expect(owners(plan)).toEqual({ "a.txt": "mine" })
    await mgr.rewindToCheckpoint(wt, TASK, { ...req, to: undo.n, undo: true })
    expect([read("a.txt"), read("b.txt")]).toEqual(["agent\n", "other\n"])
  })

  test("a file saved while files are being written is not overwritten", async () => {
    await start()
    put("a.txt", "agent\n")
    await end()
    const deps: CheckpointDeps = {
      runGit: async (exec, args, opts) => {
        if (savesUndo(args)) put("a.txt", "a person, this second\n")
        return await exec.run(["git", ...args], { cwd: opts.cwd, env: opts.env })
      },
    }
    await expect(rewind(deps, new LocalExecHost(), wt, TASK, { to: 1, who: ME, running: [] })).rejects.toThrow(
      /^CHECKPOINT_REFUSED: nothing was changed/,
    )
    expect(read("a.txt")).toBe("a person, this second\n")
    expect((await listCheckpoints(deps, new LocalExecHost(), wt, TASK)).some((c) => c.kind === "undo")).toBe(false)
  })

  const between = (when: "before" | "after", act: () => void): CheckpointDeps => ({
    runGit: async (exec, args, opts) => {
      if (when === "before" ? savesUndo(args) : checksAside(args)) act()
      const savesResult = args[0] === "commit-tree" && args.some((a) => a.includes("kind=rewind"))
      if (when === "after" && savesResult) return { stdout: "", stderr: "disk full", exitCode: 1 }
      return await exec.run(["git", ...args], { cwd: opts.cwd, env: opts.env })
    },
  })
  const agentWork = async () => {
    await start()
    put("a.txt", "agent\n")
    put("new.txt", "agent\n")
    fs.rmSync(path.join(wt, "b.txt"))
    await end()
  }
  const goBack = (deps: CheckpointDeps) => rewind(deps, new LocalExecHost(), wt, TASK, { to: 1, who: ME, running: [] })

  test.each([
    ["edits a file that goes back", { "a.txt": "a person\n", "new.txt": "agent\n" }],
    ["writes just what the file held before", { "a.txt": "a0\n", "new.txt": "agent\n" }],
    ["creates a file where one comes back", { "a.txt": "agent\n", "b.txt": "a person\n", "new.txt": "agent\n" }],
  ])("someone who %s right before the write loses nothing, and no other file moves", async (_who, disk) => {
    await agentWork()
    const act = () => {
      for (const [file, text] of Object.entries(disk)) if (text !== "agent\n") put(file, text)
    }
    await expect(goBack(between("before", act))).rejects.toThrow(/^CHECKPOINT_REFUSED: nothing was changed/)
    expect(Object.fromEntries(["a.txt", "b.txt", "new.txt"].filter(has).map((f) => [f, read(f)]))).toEqual(disk)
  })

  test("killed right after the files were written: undo still brings them back, and a later edit stays", async () => {
    await agentWork()
    const before = state()
    let dead = false
    class Dying extends LocalExecHost {
      override async run(argv: readonly string[], opts?: ExecOpts) {
        dead ||= checksAside(argv.slice(1))
        return dead ? { stdout: "", stderr: "killed", exitCode: 1 } : super.run(argv, opts)
      }
    }
    const deps: CheckpointDeps = {
      runGit: (exec, args, opts) => exec.run(["git", ...args], { cwd: opts.cwd, env: opts.env }),
    }
    await expect(rewind(deps, new Dying(), wt, TASK, { to: 1, who: ME, running: [] })).rejects.toThrow()
    expect(read("a.txt")).toBe("a0\n")
    put("later.txt", "a person\n")
    const undo = (await mgr.listCheckpoints(wt, TASK)).findLast((c) => c.kind === "undo")
    await mgr.rewindToCheckpoint(wt, TASK, { to: undo?.n ?? 0, undo: true, who: ME, running: [] })
    expect(state().files).toEqual({ ...before.files, "later.txt": "a person\n" })
  })

  test("what someone wrote after the write stays when a later step fails; the rest is put back", async () => {
    await agentWork()
    const act = () => {
      put("a.txt", "a person\n")
      put("new.txt", "a person, new\n")
    }
    await expect(goBack(between("after", act))).rejects.toThrow(/could not be put back.*a\.txt, new\.txt/)
    expect([read("a.txt"), read("new.txt"), has("b.txt")]).toEqual(["a person\n", "a person, new\n", false])
  })
})
