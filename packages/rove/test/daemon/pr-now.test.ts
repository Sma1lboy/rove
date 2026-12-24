import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { DaemonOrchestrator, TaskPRStatus } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import { landPrs, mergePr, readPrNow } from "@sma1lboy/rove-daemon/daemon/pr/pr-now.ts"
import type { PrViewResult } from "@sma1lboy/rove-daemon/daemon/pr/pr-status-collector.ts"
import { afterEach, beforeEach, describe, expect, test } from "vitest"
import { daemonRuntime } from "../../src/core/daemon-runtime.ts"

const HEAD = "a".repeat(40)
const URL = "https://github.com/acme/shop/pull/7"
const view = (over: object = {}) => ({
  number: 7,
  url: URL,
  state: "OPEN",
  baseRefName: "main",
  headRefOid: HEAD,
  mergeStateStatus: "CLEAN",
  statusCheckRollup: [{ status: "COMPLETED", conclusion: "SUCCESS" }],
  ...over,
})

function orchWith(prStatus?: object, worktreePath = "/wt") {
  const task = { id: "t", kind: "task", repo: "/repo", branch: "feat", worktreePath, prStatus } as never
  const writes: (TaskPRStatus | null)[] = []
  const orch = {
    getTask: () => task,
    setPRStatus: async (_id: string, pr: TaskPRStatus | null) => void writes.push(pr),
  } as unknown as DaemonOrchestrator
  return { orch, writes }
}

const known = () => daemonRuntime.prStatus.mapView(view(), "now") as object
const answers = (result: PrViewResult) => async () => result

describe("readPrNow", () => {
  test("a pull request the poller has not seen yet is found and stored", async () => {
    const { orch, writes } = orchWith()
    const read = await readPrNow(orch, daemonRuntime, "t", undefined, answers({ kind: "pr", view: view() }))
    expect(read.pr).toMatchObject({ number: 7, lifecycle: "open" })
    expect(writes).toHaveLength(1)
  })

  test("no pull request, no remote and no answer are three different replies", async () => {
    const { orch } = orchWith()
    const read = (result: PrViewResult) => readPrNow(orch, daemonRuntime, "t", undefined, answers(result))
    expect(await read({ kind: "empty" })).toEqual({ pr: null })
    expect(await read({ kind: "error", error: "no-remote" })).toEqual({ pr: null })
    expect(await read({ kind: "error", error: "auth" })).toEqual({ pr: null, unread: "auth" })
  })
})

describe("landPrs", () => {
  let dir: string
  const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim()
  const commit = (name: string) => {
    writeFileSync(join(dir, name), name)
    git("add", ".")
    git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", name)
    return git("rev-parse", "HEAD")
  }
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "rove-landprs-"))
    git("init", "-qb", "main")
    commit("base")
    git("checkout", "-qb", "feat")
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  test("a merged pull request says how many commits came after it, and nothing when its head is unknown here", async () => {
    const head = commit("one")
    const { orch } = orchWith(undefined, dir)
    const notes = (headRefOid: string, baseRefName = "main") => {
      const merged = view({ state: "MERGED", headRefOid, baseRefName })
      return landPrs(orch, daemonRuntime, "t", { landedOn: "main" }, undefined, answers({ kind: "pr", view: merged }))
    }
    const note = { state: "merged", number: 7, base: "main" }
    expect(await notes(head)).toEqual([{ ...note, newCommits: 0 }])
    commit("two")
    expect(await notes(head)).toEqual([{ ...note, newCommits: 1 }])
    expect(await notes(HEAD)).toEqual([note])
    expect(await notes(head, "feature-a")).toEqual([{ ...note, base: "feature-a" }])
  })
})

describe("mergePr", () => {
  function gh(before: object, after: object = { state: "MERGED" }, mergeOk = true) {
    const calls: string[][] = []
    let merged = false
    const run = async (args: readonly string[]) => {
      calls.push([...args])
      if (args[0] === "repo") return { ok: true as const, stdout: '{"viewerDefaultMergeMethod":"SQUASH"}' }
      if (args[1] === "merge") {
        merged = true
        return mergeOk ? { ok: true as const, stdout: "" } : { ok: false as const, detail: "blocked by a rule" }
      }
      return { ok: true as const, stdout: JSON.stringify(view(merged ? after : before)) }
    }
    return { run, merges: () => calls.filter((args) => args[1] === "merge") }
  }
  const settled: string[] = []
  const merge = (fake: ReturnType<typeof gh>, url = URL) => {
    const pr = { taskId: "t", url, headSha: HEAD }
    return mergePr(orchWith(known()).orch, daemonRuntime, pr, (id) => void settled.push(id), fake.run)
  }

  test("it merges only the commit the person saw, the way the repository merges", async () => {
    const fake = gh({})
    expect(await merge(fake)).toEqual({ outcome: "merged" })
    expect(settled).toEqual(["t"])
    expect(fake.merges()).toEqual([["pr", "merge", URL, "--squash", "--match-head-commit", HEAD]])
  })

  test.each([
    ["a newer commit", { headRefOid: "b".repeat(40) }, "moved"],
    ["a check still running", { statusCheckRollup: [{ status: "IN_PROGRESS" }] }, "notReady"],
    ["no checks at all", { statusCheckRollup: [] }, "notReady"],
    ["a rule that still blocks it", { mergeStateStatus: "BLOCKED" }, "notReady"],
    ["a closed pull request", { state: "CLOSED" }, "notReady"],
  ])("%s merges nothing", async (_name, before, outcome) => {
    const fake = gh(before)
    expect(await merge(fake)).toEqual({ outcome })
    expect(fake.merges()).toEqual([])
  })

  test("a refusal, a merge queue and a pull request of another session are told apart", async () => {
    expect(await merge(gh({}, {}, false))).toEqual({ outcome: "failed", detail: "blocked by a rule" })
    expect(await merge(gh({}, {}))).toEqual({ outcome: "queued" })
    const other = gh({})
    expect(await merge(other, "https://github.com/acme/shop/pull/8")).toMatchObject({ outcome: "failed" })
    expect(other.merges()).toEqual([])
  })
})
