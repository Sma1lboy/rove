import { afterAll, beforeAll, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { outcomesLedgerPath } from "@sma1lboy/rove-core/env.ts"
import { VERDICT_OPS } from "../src/ops/git/verdicts.ts"
import { fakeApi } from "./task-ops-harness.ts"

const home = mkdtempSync(join(tmpdir(), "rove-verdicts-"))
const kept = process.env.ROVE_HOME_DIR
const worktree = join(home, "wt")
const git = (...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], {
    cwd: worktree,
    encoding: "utf8",
  }).trim()

beforeAll(() => {
  process.env.ROVE_HOME_DIR = home
  mkdirSync(worktree)
  git("init", "-q")
  git("commit", "-q", "--allow-empty", "-m", "one")
})
afterAll(() => {
  if (kept === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = kept
  rmSync(home, { recursive: true, force: true })
})

test("a verdict is current only for the clean commit it was given on; the latest record wins", async () => {
  const outcome = (verdict: string, head?: string) =>
    `${JSON.stringify({ id: "o", taskId: "t1", repo: "/r", verdict, findingCount: 2, head })}\n`
  mkdirSync(join(outcomesLedgerPath(), ".."), { recursive: true })
  const read = async () => {
    const { api } = fakeApi({ "get-task": { task: { id: "t1", repo: "/r", branch: "b", worktreePath: worktree } } })
    return ((await VERDICT_OPS["verify.verdicts"]?.run({ taskIds: ["t1", "t2"] }, { api })) as { verdicts: object })
      .verdicts
  }
  const first = git("rev-parse", "HEAD")
  writeFileSync(outcomesLedgerPath(), outcome("PASS", first) + outcome("BLOCK", first))
  expect(await read()).toEqual({ t1: { verdict: "BLOCK", findings: 2, current: true } })
  writeFileSync(join(worktree, "new.txt"), "x")
  expect(await read()).toMatchObject({ t1: { current: false } })
  git("add", ".")
  git("commit", "-q", "-m", "two")
  expect(await read()).toMatchObject({ t1: { current: false } })
  writeFileSync(outcomesLedgerPath(), outcome("PASS"))
  expect(await read()).toMatchObject({ t1: { verdict: "PASS", current: false } })
})

test("a session on another machine is judged by that machine's records, commit and uncommitted files", async () => {
  const record = { taskId: "t1", repo: "/r", verdict: "WARN", findingCount: 1, head: "abcdef1234567" }
  const clean = { base: "main", files: [{ path: "x", scope: "branch" }] }
  const read = async (records: object[], sha: string, diff: object = clean, task: object = {}) => {
    const { api } = fakeApi({
      "get-task": { task },
      outcomes: { records },
      "worktree-diff": diff,
      "worktree-refs": { commits: [{ sha, subject: "one" }] },
    })
    const far = { ...api, machineOf: () => "deck" }
    return ((await VERDICT_OPS["verify.verdicts"]?.run({ taskIds: ["t1"] }, { api: far })) as { verdicts: object })
      .verdicts
  }
  expect(await read([record], "abcdef1")).toEqual({ t1: { verdict: "WARN", findings: 1, current: true } })
  expect(await read([record], "fffffff")).toMatchObject({ t1: { current: false } })
  expect(await read([record], "abcdef1", { files: [{ path: "x", scope: "working" }] })).toMatchObject({
    t1: { current: false },
  })
  expect(await read([record], "abcdef1", clean, { extraRepos: [{ repo: "/other" }] })).toEqual({})
  expect(await read([], "abcdef1")).toEqual({})
})

test("one session that cannot be read on the other machine leaves the rest of the round's verdicts", async () => {
  const { api } = fakeApi({
    "get-task": { task: {} },
    "worktree-diff": { files: [] },
    "worktree-refs": { commits: [{ sha: "abc" }] },
  })
  const far = {
    ...api,
    machineOf: () => "deck",
    verb: async <T>(name: string, argv: readonly string[]): Promise<T> => {
      if (name !== "outcomes") return api.verb<T>(name, argv)
      if (argv.includes("--task-id=t2")) throw new Error("gone")
      return { records: [{ verdict: "PASS", findingCount: 0, head: "abcd" }] } as T
    },
  }
  const run = (taskIds: string[]) => VERDICT_OPS["verify.verdicts"]?.run({ taskIds }, { api: far })
  expect(await run(["t1", "t2"])).toMatchObject({ verdicts: { t1: { current: true } }, unread: ["t2"] })
  await expect(run(["t2"])).rejects.toThrow("gone")
})
