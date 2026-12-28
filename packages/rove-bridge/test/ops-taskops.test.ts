import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test"
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { absPath, isAbsPath } from "../src/ops/args.ts"
import { type TaskOpsDeps, reorderDaemonTab, taskOps } from "../src/ops/tasks/taskops.ts"
import { taskOpDeps } from "../src/ops/tasks/tasks-shared.ts"
import { BridgeError } from "../src/transport/protocol.ts"
import { NEVER_LISTS_MODELS, T, fakeApi, isolateTaskOpDeps } from "./task-ops-harness.ts"

isolateTaskOpDeps()

const deps = (over: Partial<TaskOpsDeps> = {}): TaskOpsDeps => ({
  homeDir: () => "/home/me",
  buildCIPrompt: async (wt, s) => `fix ${s.branch} in ${wt}: ${s.checks.map((c) => c.jobName).join(",")}`,
  prPrompt: async (wt) => `open a PR from ${wt}`,
  inputTyped: async () => false,
  reorderTab: async () => true,
  openExternal: () => {},
  reveal: () => {},
  isDir: () => false,
  detectOpener: () => ({ id: "env", label: "myeditor", command: "myeditor", args: [] }),
  openWorktree: () => true,
  exists: () => true,
  canonical: (path) => path,
  runnable: () => false,
  ...over,
})

async function run(op: string, args: Record<string, unknown>, replies: Record<string, unknown> = {}, d = deps()) {
  const { api, calls } = fakeApi({ ...NEVER_LISTS_MODELS, ...replies })
  const spec = taskOps(d)[op]
  if (!spec) throw new Error(`no op ${op}`)
  return { result: await spec.run(args, { api }), calls }
}

describe("task.landPreflight", () => {
  test("answers the daemon's probe unwrapped, so the client can name the destination and commit count", async () => {
    const probe = { branch: "feat", landedOn: "main", ahead: 3, baseDir: "/r" }
    const { result, calls } = await run(
      "task.landPreflight",
      { taskId: T },
      { "task.landPreflight": { result: probe } },
    )
    expect(result).toEqual(probe)
    expect(calls).toEqual([{ rpc: "task.landPreflight", payload: { taskId: T } }])
  })

  test("refuses a task id that could read as a flag", async () => {
    await expect(run("task.landPreflight", { taskId: "--x" })).rejects.toMatchObject({ code: "BAD_ARGS" })
  })
})

describe("task.syncBase", () => {
  test("reports the base ref and whether anything merged", async () => {
    const { result } = await run(
      "task.syncBase",
      { taskId: T },
      { "task.syncBase": { result: { baseRef: "main", alreadyCurrent: true } } },
    )
    expect(result).toEqual({ baseRef: "main", alreadyCurrent: true })
  })

  test("a daemon refusal keeps its marker for the client", async () => {
    const { api } = fakeApi()
    api.rpc = async () => {
      throw Object.assign(new Error("SYNC_CONFLICT: a.ts"), { code: "RPC_ERROR" })
    }
    await expect(taskOps(deps())["task.syncBase"]?.run({ taskId: T }, { api })).rejects.toThrow(/SYNC_CONFLICT/)
  })
})

describe("task.prompt", () => {
  const task = (pr: object) => ({ task: { worktreePath: "/wt", branch: "feat", prStatus: pr } })
  const sent = (calls: readonly object[]) => calls.some((c) => "verb" in c && c.verb === "send")

  test("returns each kind's text and never sends it", async () => {
    const info = task({ number: 7, baseRef: "develop" })
    const [create, conflicts, comments] = await Promise.all(
      (["createPR", "conflicts", "comments"] as const).map((kind) =>
        run("task.prompt", { taskId: T, kind }, { "get-task": info }),
      ),
    )
    const prompt = (r: { result: unknown } | undefined) => (r?.result as { prompt: string }).prompt
    expect(prompt(create)).toBe("open a PR from /wt")
    expect(prompt(conflicts)).toContain("PR #7 has merge conflicts with develop")
    expect(prompt(comments)).toContain("PR #7 has review feedback")
    expect([create, conflicts, comments].map(prompt).some((p) => p.includes("\n"))).toBe(false)
    expect([create, conflicts, comments].some((r) => sent(r?.calls ?? []))).toBe(false)
  })

  test("commit needs no PR, asks for commits and says not to push", async () => {
    const { result, calls } = await run("task.prompt", { taskId: T, kind: "commit" }, { "get-task": task({}) })
    const prompt = (result as { prompt: string }).prompt
    expect(prompt).toContain("Commit the uncommitted changes")
    expect(prompt).toContain("do not push")
    expect(prompt).not.toContain("\n")
    expect(sent(calls)).toBe(false)
  })

  test("commit and Create PR name every repository of a session that has several", async () => {
    const extraRepos = [{ name: "api", repo: "/r/api", branch: "feat-2", worktreePath: "/wt-api" }]
    const info = { task: { ...task({}).task, repo: "/r/web", extraRepos } }
    for (const kind of ["commit", "createPR"]) {
      const { result } = await run("task.prompt", { taskId: T, kind }, { "get-task": info })
      const { prompt } = result as { prompt: string }
      expect(prompt).toContain("web at /wt (branch feat); api at /wt-api (branch feat-2)")
    }
  })

  test("a PR without a known base still names a base to merge", async () => {
    const { result } = await run("task.prompt", { taskId: T, kind: "conflicts" }, { "get-task": task({}) })
    expect((result as { prompt: string }).prompt).toContain("This task's PR has merge conflicts with its base branch")
  })

  test("behind asks for the base to be merged in and pushed, since a local merge leaves the PR behind", async () => {
    const { result } = await run("task.prompt", { taskId: T, kind: "behind" }, { "get-task": task({}) })
    const prompt = (result as { prompt: string }).prompt
    expect(prompt).toContain("is behind its base branch")
    expect(prompt).toContain("then push")
    expect(prompt).not.toContain("merge conflicts")
  })

  test("landConflicts names the local base branch and its checkout, not a PR", async () => {
    const { result } = await run(
      "task.prompt",
      { taskId: T, kind: "landConflicts" },
      { "get-task": task({}), "task.landPreflight": { result: { landedOn: "main", baseDir: "/repo" } } },
    )
    const prompt = (result as { prompt: string }).prompt
    expect(prompt).toContain("git merge main")
    expect(prompt).toContain("/repo")
    expect(prompt).toContain("Do not push")
    expect(prompt).not.toContain("PR")
  })

  test("an unknown kind is refused", async () => {
    await expect(run("task.prompt", { taskId: T, kind: "merge" })).rejects.toMatchObject({ code: "BAD_ARGS" })
  })
})

describe("tab.move", () => {
  test("up swaps with the previous tab and down with the next; the answer says whether anything moved", async () => {
    const moves: Array<[string, string, number]> = []
    const d = deps({
      reorderTab: async (task, tab, delta) => {
        moves.push([task, tab, delta])
        return tab !== "tab-1"
      },
    })
    expect((await run("tab.move", { taskId: T, tabId: "tab-2", direction: "up" }, {}, d)).result).toEqual({
      moved: true,
    })
    expect((await run("tab.move", { taskId: T, tabId: "tab-1", direction: "down" }, {}, d)).result).toEqual({
      moved: false,
    })
    expect(moves).toEqual([
      [T, "tab-2", -1],
      [T, "tab-1", 1],
    ])
  })

  test("the real mover sends the TUI's moveTab as one daemon order op, and nothing at an edge", async () => {
    const tabs = (ids: string[]) => ({
      state: { tabs: ids.map((id, i) => ({ kind: "engine", id, ordinal: i + 1 })), nextOrdinal: 4 },
      rev: 1,
    })
    const { api, calls } = fakeApi({ "tabs.get": tabs(["tab-1", "tab-2", "tab-3"]), "tabs.apply": {} })
    expect(await reorderDaemonTab(T, "tab-3", -1, api)).toBe(true)
    expect(await reorderDaemonTab(T, "tab-1", -1, api)).toBe(false)
    expect(await reorderDaemonTab(T, "tab-9", 1, api)).toBe(false)
    expect(calls.filter((c) => "rpc" in c && c.rpc === "tabs.apply")).toEqual([
      { rpc: "tabs.apply", payload: { taskId: T, ops: [{ op: "order", ids: ["tab-1", "tab-3", "tab-2"] }] } },
    ])
    const none = fakeApi({ "tabs.get": { state: null, rev: 0 } })
    expect(await reorderDaemonTab(T, "tab-1", 1, none.api)).toBe(false)
  })

  test("refuses a direction that is not up or down, and a tab id that is not a tab", async () => {
    await expect(run("tab.move", { taskId: T, tabId: "tab-2", direction: "top" })).rejects.toMatchObject({
      code: "BAD_ARGS",
    })
    await expect(run("tab.move", { taskId: T, tabId: "../x", direction: "up" })).rejects.toMatchObject({
      code: "BAD_ARGS",
    })
  })
})

describe("task.openEditor", () => {
  const opener = { id: "env", label: "myeditor", command: "myeditor", args: [] }
  const task = { "get-task": { task: { worktreePath: "/w/a" } } }

  test("opens the task's worktree with the Mac's editor; the client names only the task", async () => {
    const spawned: Array<[string, string]> = []
    const d = deps({
      detectOpener: () => opener,
      openWorktree: (path, o) => {
        spawned.push([path, o.command])
        return true
      },
    })
    const { result, calls } = await run("task.openEditor", { taskId: T }, task, d)
    expect(result).toEqual({ outcome: "opened", label: "myeditor" })
    expect(spawned).toEqual([["/w/a", "myeditor"]])
    expect(calls).toEqual([{ verb: "get-task", argv: [`--task-id=${T}`] }])
  })

  test("a task whose worktree is missing on disk is materialised first, as the TUI does", async () => {
    const spawned: string[] = []
    const onDisk: Record<string, true> = {}
    const d = deps({
      exists: (path) => path in onDisk,
      openWorktree: (path) => {
        spawned.push(path)
        return true
      },
    })
    const replies = {
      "get-task": { task: { worktreePath: "" } },
      "ensure-worktree": () => {
        onDisk["/w/new"] = true
        return { worktreePath: "/w/new" }
      },
    }
    const { calls } = await run("task.openEditor", { taskId: T }, replies, d)
    expect(spawned).toEqual(["/w/new"])
    expect(calls.map((c) => ("verb" in c ? c.verb : c.rpc))).toEqual(["get-task", "ensure-worktree"])
  })

  test("no editor and a refused spawn are separate outcomes, and nothing is spawned without an editor", async () => {
    let spawned = 0
    const none = deps({
      detectOpener: () => null,
      openWorktree: () => {
        spawned++
        return true
      },
    })
    expect((await run("task.openEditor", { taskId: T }, task, none)).result).toEqual({ outcome: "noEditor" })
    expect(spawned).toBe(0)
    const refused = deps({ detectOpener: () => opener, openWorktree: () => false })
    expect((await run("task.openEditor", { taskId: T }, task, refused)).result).toEqual({
      outcome: "failed",
      label: "myeditor",
    })
  })

  test("a worktree that cannot be materialised is NO_WORKTREE", async () => {
    const d = deps({ exists: () => false })
    const replies = { "get-task": { task: {} }, "ensure-worktree": { worktreePath: "/w/gone" } }
    await expect(run("task.openEditor", { taskId: T }, replies, d)).rejects.toMatchObject({ code: "NO_WORKTREE" })
  })
})

describe("task.openScratch", () => {
  test("always opens the Mac's home as a scratch dir task; the client names no directory", async () => {
    const { result, calls } = await run(
      "task.openScratch",
      { dir: "/etc", engine: "codex", model: "gpt-5", title: "fix login" },
      { "task.openDir": { taskId: "S1" } },
    )
    expect(result).toEqual({ taskId: "S1" })
    expect(calls.at(-1)).toEqual({
      rpc: "task.openDir",
      payload: { dir: "/home/me", noProject: true, vendor: "codex", model: "gpt-5", title: "fix login" },
    })
  })

  test("a picked engine is remembered for Scratch; the one-click + opens on the remembered one", async () => {
    let last = "claude"
    taskOpDeps.rememberEngine = (engine) => {
      last = engine
    }
    taskOpDeps.preferredEngine = () => last
    const first = await run("task.openScratch", {}, { "task.openDir": { taskId: "S1" } })
    expect(first.calls.at(-1)).toEqual({
      rpc: "task.openDir",
      payload: { dir: "/home/me", noProject: true, vendor: "claude" },
    })
    await run("task.openScratch", { engine: "codex" }, { "task.openDir": { taskId: "S2" } })
    const again = await run("task.openScratch", {}, { "task.openDir": { taskId: "S3" } })
    expect(again.calls.at(-1)).toEqual({
      rpc: "task.openDir",
      payload: { dir: "/home/me", noProject: true, vendor: "codex" },
    })
    await expect(run("task.openScratch", { engine: "nope" })).rejects.toMatchObject({ code: "UNKNOWN_ENGINE" })
  })
})

describe("task.setEngine", () => {
  test("sets engine, level and model in one daemon call; '' clears a pinned value", async () => {
    const { calls } = await run("task.setEngine", { taskId: T, engine: "codex", effort: "high", model: "" })
    expect(calls.at(-1)).toEqual({
      rpc: "task.setVendor",
      payload: { taskId: T, vendor: "codex", effort: "high", model: "" },
    })
  })

  test("leaves level and model alone when absent", async () => {
    const { calls } = await run("task.setEngine", { taskId: T, engine: "claude" })
    expect(calls.at(-1)).toEqual({ rpc: "task.setVendor", payload: { taskId: T, vendor: "claude" } })
  })

  test("refuses an engine the registry does not list and a model that is not an id", async () => {
    await expect(run("task.setEngine", { taskId: T, engine: "rm -rf" })).rejects.toMatchObject({ code: "BAD_ARGS" })
    await expect(run("task.setEngine", { taskId: T, engine: "claude", model: "a b; c" })).rejects.toMatchObject({
      code: "BAD_ARGS",
    })
  })
})

describe("fs.subdirs and repo.probe", () => {
  let root: string
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "taskops-"))
    for (const d of ["alpha", "alps", "beta", ".hidden"]) mkdirSync(join(root, d))
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  test("lists the subdirectories under the typed parent by prefix, hiding dotdirs like `ls`", async () => {
    const { result } = await run("fs.subdirs", { path: `${root}/al` })
    expect(result).toEqual({ base: `${root}/`, home: "/home/me", names: ["alpha", "alps"], git: [], dir: null })
    const all = await run("fs.subdirs", { path: `${root}/` })
    expect(all.result).toMatchObject({ names: ["alpha", "alps", "beta"] })
  })

  test("a pasted path names its folder and marks the git checkouts under it", async () => {
    mkdirSync(join(root, "beta", ".git"))
    const quoted = await run("fs.subdirs", { path: `"${root}/"` })
    expect(quoted.result).toMatchObject({ dir: root, git: ["beta"] })
    const uri = await run("fs.subdirs", { path: `file://${root}/alpha` })
    expect(uri.result).toMatchObject({ dir: `${root}/alpha` })
  })

  test("only absolute or ~ paths are listed", async () => {
    await expect(run("fs.subdirs", { path: "relative/x" })).rejects.toMatchObject({ code: "BAD_ARGS" })
  })

  test.each(["C:\\Code\\app", "C:/Code/app", "\\\\host\\share"])("%s is absolute on Windows only", (path) => {
    expect(isAbsPath(path, "win32")).toBe(true)
    expect(isAbsPath(path, "darwin")).toBe(false)
  })

  test.each(["C:app", "relative\\x", "\\rooted"])("%s is not absolute on Windows", (path) => {
    expect(isAbsPath(path, "win32")).toBe(false)
  })

  test("a POSIX absolute path counts on Windows too, and absPath refuses a relative one", () => {
    expect(isAbsPath("/w/a", "win32")).toBe(true)
    expect(absPath({ repo: "/w/a" }, "repo")).toBe("/w/a")
    expect(() => absPath({ repo: "relative/x" }, "repo")).toThrow()
  })

  test("probe names the reason a path is not a repo and lists branches for one that is", async () => {
    taskOpDeps.validateRepoPath = (p) => (p === "/r" ? null : `path does not exist: ${p}`)
    taskOpDeps.listLocalBranches = () => ["main", "dev"]
    taskOpDeps.getCurrentBranch = () => "dev"
    const bad = await run("repo.probe", { path: "/nope/" })
    expect(bad.result).toEqual({ ok: false, repo: "/nope", reason: "path does not exist: /nope" })
    const plain = await run("repo.probe", { path: `${root}/alpha` })
    expect(plain.result).toEqual({ ok: true, repo: `${root}/alpha`, git: false, branches: [], current: null })
    const ok = await run("repo.probe", { path: "/r/" })
    expect(ok.result).toEqual({ ok: true, repo: "/r", branches: ["main", "dev"], current: "dev" })
    const withWt = await run(
      "repo.probe",
      { path: "/r", adoptable: true },
      { "worktree.discoverAdoptable": { worktrees: [{ path: "/w" }] } },
    )
    expect(withWt.result).toMatchObject({ worktrees: [{ path: "/w" }] })
  })

  test("probe on another machine asks that machine, and says when the path there is a folder that is not a repository", async () => {
    const plain = await run(
      "repo.probe",
      { path: "/home/me/notes", machine: "deck" },
      { "repo-match": { repo: null, folder: true } },
    )
    expect(plain.calls).toEqual([{ verb: "repo-match", argv: ["--path=/home/me/notes"], machine: "deck" }])
    expect(plain.result).toEqual({ ok: true, repo: "/home/me/notes", git: false, branches: [], current: null })
    const repo = await run(
      "repo.probe",
      { path: "C:\\w\\app", machine: "pc" },
      { "repo-match": { repo: "C:\\w\\app" } },
    )
    expect(repo.result).toEqual({ ok: true, repo: "C:\\w\\app", branches: [], current: null })
  })

  test("probe on another machine says when that machine does not let this one look at the folder", async () => {
    const { result } = await run(
      "repo.probe",
      { path: "/home/me/notes", machine: "deck" },
      {
        "repo-match": () => {
          throw new BridgeError("INBOUND_DENIED", "not a project")
        },
      },
    )
    expect(result).toEqual({ ok: true, repo: "/home/me/notes", denied: true, branches: [], current: null })
  })
})

describe("file.openExternal", () => {
  let wt = ""
  let outside = ""
  const real = (opened: string[]) =>
    deps({
      openExternal: (p) => opened.push(p),
      canonical: (p) => {
        try {
          return require("node:fs").realpathSync(p)
        } catch {
          return null
        }
      },
      runnable: (p) => (require("node:fs").statSync(p).mode & 0o111) !== 0,
    })
  const reply = () => ({ "get-task": { task: { worktreePath: wt } } })
  beforeAll(() => {
    wt = mkdtempSync(join(tmpdir(), "rove-open-"))
    outside = mkdtempSync(join(tmpdir(), "rove-outside-"))
    writeFileSync(join(wt, "pic.png"), "x")
    writeFileSync(join(wt, "run.png"), "x")
    chmodSync(join(wt, "run.png"), 0o755)
    writeFileSync(join(wt, "notes.txt"), "x")
    writeFileSync(join(outside, "secret.png"), "x")
    symlinkSync(join(outside, "secret.png"), join(wt, "link.png"))
  })
  afterAll(() => {
    rmSync(wt, { recursive: true, force: true })
    rmSync(outside, { recursive: true, force: true })
  })

  test("opens a media file inside the worktree in the Mac's opener", async () => {
    const opened: string[] = []
    await run("file.openExternal", { taskId: T, path: "pic.png" }, reply(), real(opened))
    expect(opened).toEqual([require("node:fs").realpathSync(join(wt, "pic.png"))])
  })

  test.each(["run.png", "notes.txt", "../x.png", "/etc/hosts.png", "link.png", "missing.png"])(
    "refuses %s: anything the OS would run, plain text, climbs and symlinks out of the worktree",
    async (path) => {
      const opened: string[] = []
      await expect(run("file.openExternal", { taskId: T, path }, reply(), real(opened))).rejects.toThrow()
      expect(opened).toEqual([])
    },
  )
})

describe("file.reveal / file.openTerminal", () => {
  const reply = { "get-task": { task: { worktreePath: "/wt" } }, "tab-new": { tabId: "tab-3" } }

  test("reveal shows a path inside the worktree and refuses one that climbs out", async () => {
    const shown: string[] = []
    const d = deps({ reveal: (p) => shown.push(p) })
    await run("file.reveal", { taskId: T, path: "src/a.ts" }, reply, d)
    await expect(run("file.reveal", { taskId: T, path: "../a.ts" }, reply, d)).rejects.toThrow()
    expect(shown).toEqual(["/wt/src/a.ts"])
  })

  test("a terminal opens in the file's folder, in the folder itself, or at the root with nothing typed", async () => {
    const typed = async (path: string, isDir: boolean) => {
      const { calls } = await run("file.openTerminal", { taskId: T, path }, reply, deps({ isDir: () => isDir }))
      const call = calls.find((c) => "verb" in c && c.verb === "tab-new")
      return call && "argv" in call ? call.argv.slice(2) : null
    }
    expect(await typed("src/it's/a.ts", false)).toEqual(["--type=cd -- 'src/it'\\''s'"])
    expect(await typed("src/lib/", true)).toEqual(["--type=cd -- 'src/lib'"])
    expect(await typed("README.md", false)).toEqual([])
  })

  test("a path that could end the typed line is refused", async () => {
    await expect(run("file.openTerminal", { taskId: T, path: "a\nrm -rf x/b" }, reply)).rejects.toThrow()
  })
})

test("Create PR for a session on another machine names its own branch, not what git says at that path here", async () => {
  const { api } = fakeApi({ "get-task": { task: { worktreePath: "/wt", branch: "feat", baseRef: "origin/main" } } })
  const spec = taskOps(deps())["task.prompt"]
  const reply = await spec?.run({ taskId: T, kind: "createPR" }, { api: { ...api, machineOf: () => "mac" } })
  const { prompt } = reply as { prompt: string }
  expect(prompt).toContain("The current branch is feat.")
  expect(prompt).not.toContain("--base")
  expect(prompt).not.toContain("{{")
  expect(prompt).not.toContain("/wt")
})

test("a file of a session on another machine opens a terminal there, and is never looked up on this disk", async () => {
  const { api, calls } = fakeApi({ "tab-new": { tabId: "tab-3" } })
  const far = { api: { ...api, machineOf: () => "mac" } }
  const ops = taskOps(
    deps({
      canonical: () => {
        throw new Error("read this disk")
      },
    }),
  )
  await ops["file.openTerminal"]?.run({ taskId: T, path: "src/a.ts" }, far)
  expect(calls).toMatchObject([{ verb: "tab-new", argv: expect.arrayContaining([expect.stringContaining("'src'")]) }])
  await expect(ops["file.reveal"]?.run({ taskId: T, path: "src/a.ts" }, far)).rejects.toMatchObject({
    code: "MACHINE_UNSUPPORTED",
  })
})
