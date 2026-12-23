import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, join } from "node:path"
import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { FakeClient, stubRuntime, taskFixture } from "./api-handler-fixtures.ts"

let root: string
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8" }).trim()

function repo(name: string, commits: number, remote = true): Record<string, unknown> {
  const dir = join(root, name)
  mkdirSync(dir)
  git(dir, "init", "-q", "-b", "main")
  git(dir, "commit", "-q", "--allow-empty", "-m", "base")
  if (remote) {
    git(root, "init", "-q", "--bare", `${name}.git`)
    git(dir, "remote", "add", "origin", join(root, `${name}.git`))
    git(dir, "push", "-q", "origin", "main")
  }
  git(dir, "checkout", "-q", "-b", "feat")
  for (let i = 0; i < commits; i++) git(dir, "commit", "-q", "--allow-empty", "-m", `c${i}`)
  return { name, repo: dir, worktreePath: dir, branch: "feat", baseRef: "origin/main" }
}

const pushed = (name: string) => git(join(root, `${name}.git`), "branch", "--list", "feat") !== ""

function publish(primary: Record<string, unknown>, ...extraRepos: Record<string, unknown>[]) {
  const client = new FakeClient({
    "task.get": () => ({ task: taskFixture({ ...primary, kind: "task", extraRepos }) }),
    "task.addSessionPr": (payload) => payload,
  })
  const run = invokeVerb("publish", ["--task-id", "t1"], { client, runtime: stubRuntime() })
  return { client, run }
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "rove-publish-"))
  mkdirSync(join(root, "bin"))
  writeFileSync(
    join(root, "bin", "gh"),
    `#!/bin/sh
[ "$2" = view ] && exit 1
case "$*" in *"--base main"*) ;; *) echo "bad base: $*"; exit 1 ;; esac
echo "https://github.com/o/$(basename "$PWD")/pull/1"
`,
    { mode: 0o755 },
  )
  vi.stubEnv("PATH", `${join(root, "bin")}${delimiter}${process.env.PATH}`)
})
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(root, { recursive: true, force: true })
})

it.skipIf(process.platform === "win32")(
  "a session over several repositories pushes each one that has commits, and says what happened to every one",
  async () => {
    const { client, run } = publish(repo("web", 1), repo("api", 2), repo("docs", 0), repo("lost", 1, false))
    const reply = (await run) as { repos: Record<string, unknown>[] }
    expect(reply).toMatchObject({ branch: "feat", pushed: true, pr: { url: "https://github.com/o/web/pull/1" } })
    expect(reply.repos).toMatchObject([
      { name: "web", pushed: true, pr: { url: "https://github.com/o/web/pull/1" } },
      { name: "api", pushed: true, pr: { url: "https://github.com/o/api/pull/1" } },
      { name: "docs", pushed: false, unchanged: true },
      { name: "lost", pushed: false, error: expect.stringContaining("git push to origin failed") },
    ])
    expect([pushed("web"), pushed("api"), pushed("docs")]).toEqual([true, true, false])
    expect(client.requests.filter((r) => r.name === "task.addSessionPr")).toHaveLength(2)
  },
)

it.skipIf(process.platform === "win32")("nothing pushed anywhere is a failure, not a success", async () => {
  await expect(publish(repo("web", 1, false)).run).rejects.toMatchObject({ code: "PUSH_FAILED" })
})
