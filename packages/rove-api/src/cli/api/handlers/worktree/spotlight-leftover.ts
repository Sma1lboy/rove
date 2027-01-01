import { spawnSync } from "node:child_process"
import { resolve } from "node:path"

const BASELINE = "refs/rove/spotlight/baseline"
const CLONE = process.platform === "darwin" ? "/bin/cp -Rpc" : "cp -a --reflink=auto"

const quoted = (path: string) => `'${path.replaceAll("'", "'\\''")}'`

export function spotlightLeftover(argv: readonly string[], cwd: string): string | null {
  const at = argv.findIndex((arg) => arg === "--repo" || arg.startsWith("--repo="))
  const repo = at < 0 ? "." : argv[at] === "--repo" ? (argv[at + 1] ?? ".") : argv[at]!.slice("--repo=".length)
  const git = (...args: string[]) =>
    spawnSync("git", args, { env: process.env, cwd: resolve(cwd, repo), encoding: "utf8" }).stdout?.trim() ?? ""
  if (!git("rev-parse", "-q", "--verify", BASELINE)) return null
  const [top, gitDir, commonDir] = git(
    "rev-parse",
    "--path-format=absolute",
    "--show-toplevel",
    "--git-dir",
    "--git-common-dir",
  ).split("\n")
  const main = gitDir === commonDir ? top : /^worktree (.+)$/m.exec(git("worktree", "list", "--porcelain"))?.[1]
  if (!main) return null

  const copy = `${main}.before-restore`
  const command = [
    `cd ${quoted(main)}`,
    `git rev-parse -q --verify ${BASELINE}`,
    `test ! -e ${quoted(copy)}`,
    `${CLONE} ${quoted(main)} ${quoted(copy)}`,
    "git -c submodule.recurse=false stash push --include-untracked -m before-spotlight-restore",
    `git update-ref -d ${BASELINE}`,
  ].join(" && ")
  return `spotlight was removed, and it left ${main} mirrored. First run \`rove daemon restart\`, which ends a mirror that is still live. Then go back to your last commit with \`${command}\`. It first copies the whole folder to ${copy}, which has to be a free name; take anything you still need from there, then delete it`
}
