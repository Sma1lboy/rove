import { execFile } from "node:child_process"
import { realpath, stat } from "node:fs/promises"
import { isAbsolute, resolve } from "node:path"
import { promisify } from "node:util"

const execFileAsync = promisify(execFile)

export async function gitCommonDir(path: string): Promise<string> {
  const { stdout } = await execFileAsync("git", ["-C", path, "rev-parse", "--git-common-dir"])
  const dir = stdout.trim()
  return realpath(isAbsolute(dir) ? dir : resolve(path, dir))
}

export async function gitMainWorktree(path: string): Promise<string | null> {
  const { stdout } = await execFileAsync("git", ["-C", path, "worktree", "list", "--porcelain"])
  const first = stdout
    .split(/\r?\n/)
    .find((line) => line.startsWith("worktree "))
    ?.slice("worktree ".length)
    .trim()
  return first ? await realpath(first) : null
}

export async function gitTopLevel(path: string): Promise<string> {
  const { stdout } = await execFileAsync("git", ["-C", path, "rev-parse", "--show-toplevel"])
  return stdout.trim()
}

export async function resolveRepoRoot(raw: string): Promise<{ repoRoot: string | null; repoKey: string }> {
  const absolute = resolve(raw)
  const s = await stat(absolute).catch(() => null)
  if (!s?.isDirectory()) throw new Error("repoRoot does not exist")
  const [repoRoot, repoKey] = await Promise.all([gitMainWorktree(absolute), gitCommonDir(absolute)])
  return { repoRoot, repoKey }
}
