import { execFileSync } from "node:child_process"
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { IssuesStore } from "@sma1lboy/rove-daemon/daemon/stores/issues-store.ts"
import { afterEach, describe, expect, it } from "vitest"

const cleanups: string[] = []

async function makeRepo(): Promise<string> {
  const repo = await mkdtemp(join(tmpdir(), "rove-issues-store-"))
  cleanups.push(repo)
  execFileSync("git", ["init", "--quiet"], { cwd: repo })
  await writeFile(join(repo, "README.md"), "fixture\n", "utf8")
  execFileSync("git", ["add", "."], { cwd: repo })
  execFileSync(
    "git",
    ["-c", "user.email=test@example.com", "-c", "user.name=Test", "commit", "--quiet", "-m", "fixture"],
    {
      cwd: repo,
    },
  )
  return repo
}

afterEach(async () => {
  while (cleanups.length) {
    await rm(cleanups.pop()!, { recursive: true, force: true })
  }
})

describe("IssuesStore", () => {
  it("rejects plain directories with a clean non-git error", async () => {
    const dir = await mkdtemp(join(tmpdir(), "rove-issues-store-plain-"))
    cleanups.push(dir)
    const storePath = join(dir, "home", ".rove", "issues.json")
    const store = new IssuesStore(storePath)

    await expect(store.list(dir)).rejects.toThrow("repoRoot is not a git repository")
  })

  it("shares daemon issue state across git worktrees", async () => {
    const repo = await makeRepo()
    const parent = await mkdtemp(join(tmpdir(), "rove-issues-store-wt-"))
    cleanups.push(parent)
    const worktree = join(parent, "task")
    execFileSync("git", ["worktree", "add", "--quiet", worktree, "-b", "task"], { cwd: repo })

    const storePath = join(parent, "home", ".rove", "issues.json")
    const store = new IssuesStore(storePath)
    const canonicalRepo = await realpath(repo)

    await expect(store.list(repo)).resolves.toMatchObject({
      repoRoot: canonicalRepo,
      exists: false,
      nextId: 1,
      issues: [],
    })
    await store.mutate(repo, { type: "create", title: "Daemon issue", body: "shared state" })
    await expect(store.repos()).resolves.toEqual([canonicalRepo])
    await expect(store.mutate(worktree, { type: "setStatus", id: 1, status: "done" })).resolves.toMatchObject({
      repoRoot: canonicalRepo,
      issues: [{ id: 1, status: "done" }],
    })

    await expect(store.list(repo)).resolves.toMatchObject({
      repoRoot: canonicalRepo,
      exists: true,
      nextId: 2,
      issues: [{ id: 1, title: "Daemon issue", status: "done", body: "shared state" }],
    })
    await expect(store.list(worktree)).resolves.toMatchObject({
      repoRoot: canonicalRepo,
      exists: true,
      nextId: 2,
      issues: [{ id: 1, title: "Daemon issue", status: "done", body: "shared state" }],
    })
  })

  it("does not drop mutations when two different repos write concurrently", async () => {
    const repoA = await makeRepo()
    const repoB = await makeRepo()
    const parent = await mkdtemp(join(tmpdir(), "rove-issues-store-conc-"))
    cleanups.push(parent)
    const store = new IssuesStore(join(parent, "home", ".rove", "issues.json"))

    const N = 15
    const ops: Promise<unknown>[] = []
    for (let i = 0; i < N; i++) {
      ops.push(store.mutate(repoA, { type: "create", title: `A${i}` }))
      ops.push(store.mutate(repoB, { type: "create", title: `B${i}` }))
    }
    await Promise.all(ops)

    await expect(store.list(repoA)).resolves.toMatchObject({ exists: true, nextId: N + 1 })
    await expect(store.list(repoB)).resolves.toMatchObject({ exists: true, nextId: N + 1 })
    expect((await store.list(repoA)).issues).toHaveLength(N)
    expect((await store.list(repoB)).issues).toHaveLength(N)
  })

  it("migrates a stored worktree repoRoot back to the main worktree on list", async () => {
    const repo = await makeRepo()
    const parent = await mkdtemp(join(tmpdir(), "rove-issues-store-wt-"))
    cleanups.push(parent)
    const worktree = join(parent, "task")
    execFileSync("git", ["worktree", "add", "--quiet", worktree, "-b", "task"], { cwd: repo })

    const storePath = join(parent, "home", ".rove", "issues.json")
    const store = new IssuesStore(storePath)
    const canonicalRepo = await realpath(repo)

    await store.mutate(worktree, { type: "create", title: "From worktree" })
    const before = JSON.parse(await readFile(storePath, "utf8")) as {
      repos: Record<string, { repoRoot: string }>
    }
    expect(Object.values(before.repos)[0]?.repoRoot).toBe(canonicalRepo)

    await writeFile(
      storePath,
      `${JSON.stringify(
        {
          version: 1,
          repos: Object.fromEntries(
            Object.entries(before.repos).map(([key, value]) => [key, { ...value, repoRoot: worktree }]),
          ),
        },
        null,
        2,
      )}\n`,
      "utf8",
    )

    await expect(store.list(worktree)).resolves.toMatchObject({
      repoRoot: canonicalRepo,
      exists: true,
      issues: [{ id: 1, title: "From worktree" }],
    })

    const after = JSON.parse(await readFile(storePath, "utf8")) as {
      repos: Record<string, { repoRoot: string }>
    }
    expect(Object.values(after.repos)[0]?.repoRoot).toBe(canonicalRepo)
  })

  describe("update carrying a taskId", () => {
    async function seeded(): Promise<{ repo: string; store: IssuesStore }> {
      const repo = await makeRepo()
      const home = await mkdtemp(join(tmpdir(), "rove-issues-store-update-link-"))
      cleanups.push(home)
      const store = new IssuesStore(join(home, ".rove", "issues.json"))
      await store.mutate(repo, { type: "create", title: "Story", body: "B1" })
      return { repo, store }
    }

    it("applies title, body and the link in one write", async () => {
      const { repo, store } = await seeded()
      await store.mutate(repo, { type: "update", id: 1, title: "Renamed", body: "B2", taskId: "task-abc" })
      expect((await store.list(repo)).issues[0]).toMatchObject({ title: "Renamed", body: "B2", taskId: "task-abc" })
    })

    it("taskId null unlinks; absent leaves the link alone", async () => {
      const { repo, store } = await seeded()
      await store.mutate(repo, { type: "update", id: 1, taskId: "task-abc" })
      await store.mutate(repo, { type: "update", id: 1, title: "Renamed" })
      expect((await store.list(repo)).issues[0]).toMatchObject({ title: "Renamed", taskId: "task-abc" })
      await store.mutate(repo, { type: "update", id: 1, taskId: null })
      expect((await store.list(repo)).issues[0]?.taskId).toBeUndefined()
    })

    it("a rejected taskId writes nothing — the title does not half-land", async () => {
      const { repo, store } = await seeded()
      await expect(store.mutate(repo, { type: "update", id: 1, title: "Renamed", taskId: "" })).rejects.toThrow(
        "taskId must be a non-empty string or null",
      )
      expect((await store.list(repo)).issues[0]).toMatchObject({ title: "Story", body: "B1" })
    })

    it("an update that omits body leaves a concurrently-written body alone", async () => {
      const { repo, store } = await seeded()
      await store.mutate(repo, { type: "update", id: 1, body: "AGENT WROTE THIS" })
      await store.mutate(repo, { type: "update", id: 1, title: "Typo fixed" })
      expect((await store.list(repo)).issues[0]).toMatchObject({ title: "Typo fixed", body: "AGENT WROTE THIS" })
    })
  })

  describe("mirrorTaskDone", () => {
    async function linkedStore(): Promise<{ repo: string; store: IssuesStore }> {
      const repo = await makeRepo()
      const home = await mkdtemp(join(tmpdir(), "rove-issues-store-mirror-"))
      cleanups.push(home)
      const store = new IssuesStore(join(home, ".rove", "issues.json"))
      await store.mutate(repo, { type: "create", title: "Linked" })
      await store.mutate(repo, { type: "link", id: 1, taskId: "task-abc" })
      return { repo, store }
    }

    it("flips the issue linked to a task to done and returns the new state", async () => {
      const { repo, store } = await linkedStore()
      const next = await store.mirrorTaskDone(repo, "task-abc")
      expect(next?.issues.find((i) => i.id === 1)?.status).toBe("done")
    })

    it("returns null when the linked issue is already done (no re-clobber)", async () => {
      const { repo, store } = await linkedStore()
      await store.mutate(repo, { type: "setStatus", id: 1, status: "done" })
      expect(await store.mirrorTaskDone(repo, "task-abc")).toBeNull()
    })
  })

  describe("unlinkTask", () => {
    async function linkedStore(): Promise<{ repo: string; store: IssuesStore }> {
      const repo = await makeRepo()
      const home = await mkdtemp(join(tmpdir(), "rove-issues-store-unlink-"))
      cleanups.push(home)
      const store = new IssuesStore(join(home, ".rove", "issues.json"))
      await store.mutate(repo, { type: "create", title: "Linked" })
      await store.mutate(repo, { type: "link", id: 1, taskId: "task-abc" })
      return { repo, store }
    }

    it("clears the link of the issue pointing at the task", async () => {
      const { repo, store } = await linkedStore()
      const next = await store.unlinkTask(repo, "task-abc")
      expect(next?.issues.find((i) => i.id === 1)?.taskId).toBeUndefined()
      expect((await store.list(repo)).issues.find((i) => i.id === 1)?.taskId).toBeUndefined()
    })

    it("has nothing to unlink for a directory outside git", async () => {
      const dir = await mkdtemp(join(tmpdir(), "rove-issues-store-plain-"))
      cleanups.push(dir)
      const store = new IssuesStore(join(dir, "home", ".rove", "issues.json"))
      expect(await store.unlinkTask(dir, "task-abc")).toBeNull()
    })
  })

  describe("created stamp", () => {
    it("honours a valid ROVE_ISSUES_TODAY pin and ignores a malformed one", async () => {
      const repo = await makeRepo()
      const home = await mkdtemp(join(tmpdir(), "rove-issues-store-stamp-"))
      cleanups.push(home)
      const store = new IssuesStore(join(home, ".rove", "issues.json"))
      const prior = process.env.ROVE_ISSUES_TODAY
      try {
        process.env.ROVE_ISSUES_TODAY = "2026-07-15"
        await store.mutate(repo, { type: "create", title: "Pinned" })
        process.env.ROVE_ISSUES_TODAY = "yesterday"
        const state = await store.mutate(repo, { type: "create", title: "Unpinned" })
        expect(state.issues.find((i) => i.title === "Pinned")?.created).toBe("2026-07-15")
        const today = new Date()
        const expected = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`
        expect(state.issues.find((i) => i.title === "Unpinned")?.created).toBe(expected)
      } finally {
        if (prior === undefined) Reflect.deleteProperty(process.env, "ROVE_ISSUES_TODAY")
        else process.env.ROVE_ISSUES_TODAY = prior
      }
    })
  })
})

describe("IssuesStore corrupt-record honesty", () => {
  async function seed(
    entry: Record<string, unknown>,
    nextId: unknown,
  ): Promise<{ store: IssuesStore; repo: string; storePath: string }> {
    const repo = await realpath(await makeRepo())
    const dir = await mkdtemp(join(tmpdir(), "rove-issues-corrupt-"))
    cleanups.push(dir)
    const storePath = join(dir, "issues.json")
    const store = new IssuesStore(storePath)
    await store.mutate(repo, { type: "create", title: "ship the thing" })
    await store.mutate(repo, { type: "create", title: "second story" })
    const raw = JSON.parse(await readFile(storePath, "utf8")) as {
      repos: Record<string, { nextId: unknown; issues: Record<string, unknown>[] }>
    }
    const key = Object.keys(raw.repos)[0]!
    raw.repos[key]!.issues[0] = { ...raw.repos[key]!.issues[0], ...entry }
    raw.repos[key]!.nextId = nextId
    await writeFile(storePath, JSON.stringify(raw), "utf8")
    return { store, repo, storePath }
  }

  it("counts an unreadable entry instead of reporting the survivors as the whole board", async () => {
    const { store, repo } = await seed({ id: "2" }, 3)
    const listed = await store.list(repo)
    expect(listed.issues).toHaveLength(1)
    expect(listed.skipped).toBe(1)
  })

  it("allocates past the highest id on disk when nextId is corrupt", async () => {
    const { store, repo } = await seed({}, "3")
    await expect(store.list(repo)).resolves.toMatchObject({ nextId: 3 })
    const created = await store.mutate(repo, { type: "create", title: "collision probe" })
    expect(created.issues[0]?.id).toBe(3)
    expect(new Set(created.issues.map((issue) => issue.id)).size).toBe(created.issues.length)
  })

  it("keeps an unreadable entry on disk across an unrelated mutation", async () => {
    const { store, repo, storePath } = await seed({ id: "2" }, 3)
    await store.mutate(repo, { type: "setStatus", id: 1, status: "done" })
    const onDisk = JSON.parse(await readFile(storePath, "utf8")) as {
      repos: Record<string, { issues: { id: unknown }[] }>
    }
    const ids = Object.values(onDisk.repos)[0]!.issues.map((issue) => issue.id)
    expect(ids).toContain("2")
    await expect(store.list(repo)).resolves.toMatchObject({ skipped: 1 })
  })

  it("refuses to write over a record whose `issues` is an object, and never calls it skipped: 0", async () => {
    const repo = await realpath(await makeRepo())
    const dir = await mkdtemp(join(tmpdir(), "rove-issues-object-"))
    cleanups.push(dir)
    const storePath = join(dir, "issues.json")
    const store = new IssuesStore(storePath)
    await store.mutate(repo, { type: "create", title: "ship the thing" })
    await store.mutate(repo, { type: "create", title: "second story" })
    const raw = JSON.parse(await readFile(storePath, "utf8")) as {
      repos: Record<string, { issues: unknown }>
    }
    const key = Object.keys(raw.repos)[0]!
    const before = raw.repos[key]!.issues as { id: number }[]
    raw.repos[key]!.issues = Object.fromEntries(before.map((issue) => [String(issue.id), issue]))
    await writeFile(storePath, JSON.stringify(raw), "utf8")

    await expect(store.list(repo)).resolves.toMatchObject({ skipped: 2 })
    await expect(store.mutate(repo, { type: "create", title: "would erase two" })).rejects.toThrow(
      "ISSUE_STORE_UNREADABLE",
    )
    const after = JSON.parse(await readFile(storePath, "utf8")) as { repos: Record<string, { issues: unknown }> }
    expect(after.repos[key]!.issues).toEqual(raw.repos[key]!.issues)
  })

  it("counts an unusable id toward the next allocation, so the fallback cannot reuse it", async () => {
    const { store, repo } = await seed({ id: "2" }, "nope")
    const created = await store.mutate(repo, { type: "create", title: "after the hole" })
    expect(created.issues[0]?.id).toBe(3)
  })
})
