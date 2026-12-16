import type { ExecHost } from "../../exec/exec-host.ts"
import { READ_ONLY_GIT_ENV } from "../../lib/node/process/git-env.ts"

export async function resolveWorktreeStart(exec: ExecHost, cwd: string, base: string): Promise<string> {
  const read = (...args: string[]) => exec.run(["git", ...args], { cwd, env: READ_ONLY_GIT_ENV })
  const branch = base.replace(/^refs\/heads\//, "")
  const local = `refs/heads/${branch}`
  const origin = `refs/remotes/origin/${branch}`
  const format = "%(refname) %(objectname) %(upstream) %(upstream:remotename) %(upstream:remoteref)"
  const refs = await read("for-each-ref", `--format=${format}`, local, origin)
  const rows = refs.stdout.split("\n")
  const match = rows.find((row) => row.startsWith(`${local} `))
  if (!match) return base

  const [, original, upstream, remote, source] = match.split(" ")
  if (!upstream && !rows.some((row) => row.startsWith(`${origin} `))) return base
  if (remote !== ".") {
    await exec.run(
      [
        "git",
        "fetch",
        "--no-tags",
        "--no-write-fetch-head",
        "--no-recurse-submodules",
        "--",
        remote || "origin",
        source || local,
      ],
      {
        cwd,
        env: { GIT_TERMINAL_PROMPT: "0" },
        signal: AbortSignal.timeout(10_000),
      },
    )
  }
  const tip = await read("rev-parse", "--verify", "--quiet", upstream || origin)
  if (tip.exitCode !== 0) return base
  const commit = tip.stdout.trim()
  if (commit === original) return base
  const ancestor = await read("merge-base", "--is-ancestor", local, commit)
  return ancestor.exitCode === 0 ? commit : base
}
