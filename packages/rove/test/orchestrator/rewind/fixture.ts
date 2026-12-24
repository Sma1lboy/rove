import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { type ExecHost, LocalExecHost, RemoteExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import {
  type CheckpointDeps,
  listCheckpoints,
  takeCheckpoint,
} from "@sma1lboy/rove-core/orchestrator/worktree/checkpoint.ts"
import { planRewind, rewind } from "@sma1lboy/rove-core/orchestrator/worktree/rewind/rewind.ts"

export const TASK = "task-rewind"
export const ME = "t1::tab-1"

const local = new LocalExecHost()
export const hosts: [string, ExecHost][] = [
  ["this computer", local],
  [
    "another computer",
    new RemoteExecHost(
      { host: "h", user: "u", auth: { kind: "key" }, controlPath: "/nowhere" },
      () => ({ stdout: "", stderr: "", exitCode: 0 }),
      (argv) => local.run(["sh", "-c", argv.at(-1) ?? ""], { cwd: "/" }),
    ),
  ],
]

type Hook = (args: readonly string[], env: Readonly<Record<string, string>>) => boolean

export const savesUndo: Hook = (args) => args[0] === "commit-tree" && args.some((a) => a.includes("kind=undo"))
export const savesResult: Hook = (args) => args[0] === "commit-tree" && args.some((a) => a.includes("kind=rewind"))
export const checksAside: Hook = (args) => args[0] === "hash-object" && args.some((a) => a.includes("/out/"))
export const asks = (argv: readonly string[], ...words: string[]): boolean =>
  words.every((word) => argv.some((arg) => arg.includes(word)))
export const stages: Hook = (args, env) => args.includes("--refresh") && env.GIT_INDEX_FILE?.endsWith("-next") === true

export function git(cwd: string, ...args: string[]): string {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" })
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr}`)
  return r.stdout
}

export function makeFixture(exec: ExecHost, above: string = os.tmpdir()) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "rove-rewind-")))
  const repo = path.join(top, "repo")
  fs.mkdirSync(repo)
  git(repo, "init", "-q", ".")
  git(repo, "config", "user.email", "test@example.com")
  git(repo, "config", "user.name", "Test")
  fs.writeFileSync(path.join(repo, "a.txt"), "a0\n")
  fs.writeFileSync(path.join(repo, "b.txt"), "b0\n")
  git(repo, "add", "-A")
  git(repo, "commit", "-qm", "init")
  const home = fs.realpathSync(fs.mkdtempSync(path.join(above, "rove-rewind-wt-")))
  const wt = path.join(home, "wt")
  git(repo, "worktree", "add", "-q", wt, "-b", "feature")
  const at = (rel: string) => path.join(wt, rel)
  const deps = (when?: Hook, act?: () => void): CheckpointDeps => {
    let done = false
    return {
      runGit: async (host, args, opts) => {
        if (!done && when?.(args, opts.env ?? {})) {
          done = true
          act?.()
        }
        return host.run(["git", ...args], { cwd: opts.cwd, env: opts.env })
      },
    }
  }
  const req = { who: ME, running: [] as string[] }
  const take = (opts: Parameters<typeof takeCheckpoint>[4]) => takeCheckpoint(deps(), exec, wt, TASK, opts)
  return {
    top,
    repo,
    wt,
    at,
    deps,
    git: (...args: string[]) => git(wt, ...args),
    put: (rel: string, content: string | Buffer, mode?: number) => {
      fs.mkdirSync(path.dirname(at(rel)), { recursive: true })
      fs.writeFileSync(at(rel), content)
      if (mode !== undefined) fs.chmodSync(at(rel), mode)
    },
    read: (rel: string) => (fs.existsSync(at(rel)) ? fs.readFileSync(at(rel), "utf8") : "<gone>"),
    bytes: (rel: string) => fs.readFileSync(at(rel)).toString("latin1"),
    mode: (rel: string) => (fs.statSync(at(rel)).mode & 0o7777).toString(8),
    save: () =>
      take({}) as Promise<{
        created: true
        checkpoint: Awaited<ReturnType<typeof take>>["checkpoint"]
        uncaptured: string[]
      }>,
    start: async (who = ME, by: string[] = []) => (await take({ kind: "start", who, by })).checkpoint,
    end: async (by: string[] = [ME]) => (await take({ by })).checkpoint,
    list: () => listCheckpoints(deps(), exec, wt, TASK),
    plan: (to: number, more = {}) => planRewind(deps(), exec, wt, TASK, { ...req, to, ...more }),
    back: (to: number, more = {}, using = deps(), on: ExecHost = exec) =>
      rewind(using, on, wt, TASK, { ...req, to, ...more }),
    undo: (to: number) => rewind(deps(), exec, wt, TASK, { ...req, to, undo: true }),
    leftovers: () => {
      const gitDir = git(wt, "rev-parse", "--absolute-git-dir").trim()
      return [...fs.readdirSync(gitDir), ...fs.readdirSync(wt)].filter((name) => /rove-(rewind|ckpt)/.test(name))
    },
    clean: () => {
      fs.rmSync(top, { recursive: true, force: true })
      fs.rmSync(home, { recursive: true, force: true })
    },
  }
}

export type Fixture = ReturnType<typeof makeFixture>
