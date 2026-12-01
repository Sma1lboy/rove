import type { ExecHost, ExecResult } from "@sma1lboy/rove-core/exec/exec-host.ts"
import type { WorktreeExecDeps } from "@sma1lboy/rove-core/orchestrator/worktree/exec-deps.ts"
import { GitWorktreeManager } from "@sma1lboy/rove-core/orchestrator/worktree/manager.ts"
import { describe, expect, it } from "vitest"

const BASE = "/srv/work"
const REMOTE_KEY = "ssh://dev@box:2222"

function fakeRemote(script: (argv: readonly string[]) => ExecResult) {
  const runs: Array<{ argv: readonly string[]; cwd?: string }> = []
  const exec: ExecHost = {
    isRemote: true,
    async run(argv, opts) {
      runs.push({ argv, cwd: opts?.cwd })
      return script(argv)
    },
    exists: async () => false,
    mkdirp: async () => {},
    readFile: async () => null,
    readdir: async () => [],
    wrapCommand: (c) => c,
    ensureReady: () => {},
  }
  return { exec, runs }
}

function remoteDeps(exec: ExecHost): WorktreeExecDeps {
  return {
    execForRepo: () => exec,
    execForPath: () => exec,
    remoteBasePath: (key) => (key === REMOTE_KEY ? BASE : null),
  }
}

describe("GitWorktreeManager — remote project", () => {
  it("creates the worktree under <basePath>/.rove/worktrees on the remote git dir", async () => {
    const ok: ExecResult = { stdout: "", stderr: "", exitCode: 0 }
    const { exec, runs } = fakeRemote((argv) => {
      if (argv.includes("list") && argv.includes("--porcelain")) {
        return {
          stdout: `worktree ${BASE}/.rove/worktrees/panda\nHEAD abc123\nbranch refs/heads/feat\n\n`,
          stderr: "",
          exitCode: 0,
        }
      }
      if (argv.includes("status")) return ok
      if (argv.includes("show-ref")) return { stdout: "", stderr: "", exitCode: 1 }
      return ok
    })
    const mgr = new GitWorktreeManager(remoteDeps(exec))

    const info = await mgr.createForTask({ repo: REMOTE_KEY, slug: "panda", branch: "feat" })
    expect(info.path).toBe(`${BASE}/.rove/worktrees/panda`)
    expect(info.branch).toBe("feat")

    const addRun = runs.find((r) => r.argv.includes("add"))
    expect(addRun?.cwd).toBe(BASE)
    expect(addRun?.argv).toEqual(["git", "worktree", "add", "-b", "feat", `${BASE}/.rove/worktrees/panda`])
    expect(runs.every((r) => r.argv[0] === "git")).toBe(true)
  })

  it("list() recognizes canonical and legacy managed remote roots and skips outside worktrees", async () => {
    const { exec } = fakeRemote((argv) => {
      if (argv.includes("list") && argv.includes("--porcelain")) {
        return {
          stdout: [
            `worktree ${BASE}\nHEAD aaa\nbranch refs/heads/main\n`,
            `worktree ${BASE}/.rove/worktrees/panda\nHEAD bbb\nbranch refs/heads/feat\n`,
            `worktree ${BASE}/.rove/worktrees/otter\nHEAD ddd\nbranch refs/heads/legacy\n`,
            "worktree /elsewhere/wt\nHEAD ccc\nbranch refs/heads/other\n",
          ].join("\n"),
          stderr: "",
          exitCode: 0,
        }
      }
      return { stdout: "", stderr: "", exitCode: 0 }
    })
    const mgr = new GitWorktreeManager(remoteDeps(exec))
    const infos = await mgr.list(REMOTE_KEY)
    expect(infos.map((i) => i.path)).toEqual([`${BASE}/.rove/worktrees/panda`, `${BASE}/.rove/worktrees/otter`])
  })
})
