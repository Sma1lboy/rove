import { execFileSync } from "node:child_process"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { worktreeTurnDiff, worktreeTurns } from "@sma1lboy/rove-client/worktree/turn-diff.ts"
import { execHostForWorktreePath } from "@sma1lboy/rove-core/exec/resolve.ts"
import { takeCheckpoint } from "@sma1lboy/rove-core/orchestrator/worktree/checkpoint.ts"
import { describe, expect, test } from "vitest"

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...args], { cwd, encoding: "utf8" })

const deps = {
  async runGit(
    exec: ReturnType<typeof execHostForWorktreePath>,
    args: readonly string[],
    opts: { cwd: string; env?: Readonly<Record<string, string>> },
  ) {
    const r = await exec.run(["git", ...args], { cwd: opts.cwd, env: opts.env })
    return { stdout: r.stdout, stderr: r.stderr, exitCode: r.exitCode }
  },
}
const checkpoint = (dir: string, opts: Parameters<typeof takeCheckpoint>[4] = {}) =>
  takeCheckpoint(deps, execHostForWorktreePath(dir), dir, "T1", opts)

function repo(): string {
  const dir = mkdtempSync(join(tmpdir(), "rove-turn-"))
  git(dir, "init", "-q", "-b", "main")
  writeFileSync(join(dir, "a.ts"), "a = 1\n")
  git(dir, "add", ".")
  git(dir, "commit", "-q", "-m", "one")
  return dir
}

const changed = (text: string) => text.split("\n").filter((l) => /^[+-][^+-]/.test(l))

describe("turn diff", () => {
  test("no checkpoint yet is its own error, not an empty diff", async () => {
    await expect(worktreeTurnDiff(repo(), "T1", ".")).rejects.toMatchObject({ code: "NO_CHECKPOINT" })
  })

  test("shows only the latest turn, the work since it while unsaved, and any earlier turn on request", async () => {
    const dir = repo()
    writeFileSync(join(dir, "a.ts"), "a = 2\n")
    await checkpoint(dir)

    const first = await worktreeTurnDiff(dir, "T1", ".")
    expect(first.turn).toEqual({ n: 1, live: false })
    expect(first.kind === "diff" && changed(first.text)).toEqual(["-a = 1", "+a = 2"])

    writeFileSync(join(dir, "a.ts"), "a = 3\n")
    writeFileSync(join(dir, "new.ts"), "fresh\n")
    const live = await worktreeTurnDiff(dir, "T1", ".")
    expect(live.turn).toEqual({ n: 1, live: true })
    expect(live.kind === "diff" && changed(live.text)).toEqual(["-a = 2", "+a = 3", "+fresh"])

    await checkpoint(dir)
    const second = await worktreeTurnDiff(dir, "T1", ".")
    expect(second.turn).toEqual({ n: 2, live: false })
    expect(second.kind === "diff" && changed(second.text)).toEqual(["-a = 2", "+a = 3", "+fresh"])

    const back = await worktreeTurnDiff(dir, "T1", "a.ts", { turn: 1 })
    expect(back.kind === "diff" && changed(back.text)).toEqual(["-a = 1", "+a = 2"])
    expect((await worktreeTurns(dir, "T1")).map((t) => t.n)).toEqual([1, 2])
    await expect(worktreeTurnDiff(dir, "T1", ".", { turn: 9 })).rejects.toMatchObject({
      code: "CHECKPOINT_NOT_FOUND",
    })
  })

  test("a turn starts where its prompt found the files, and going back is not a turn", async () => {
    const dir = repo()
    writeFileSync(join(dir, "a.ts"), "a = 2\n")
    await checkpoint(dir)
    writeFileSync(join(dir, "a.ts"), "a = 2\nby hand\n")
    await checkpoint(dir, { kind: "start" })
    writeFileSync(join(dir, "a.ts"), "a = 2\nby hand\nby the agent\n")
    await checkpoint(dir)
    const last = async () => {
      const diff = await worktreeTurnDiff(dir, "T1", ".")
      return { turn: diff.turn, lines: diff.kind === "diff" && changed(diff.text) }
    }
    const turn = { turn: { n: 3, live: false }, lines: ["+by the agent"] }
    expect(await last()).toEqual(turn)

    await checkpoint(dir, { kind: "undo" })
    writeFileSync(join(dir, "a.ts"), "a = 2\nby hand\n")
    await checkpoint(dir, { kind: "rewind" })
    expect(await last()).toEqual(turn)
    expect((await worktreeTurns(dir, "T1")).map((t) => t.n)).toEqual([1, 3])
  })
})
