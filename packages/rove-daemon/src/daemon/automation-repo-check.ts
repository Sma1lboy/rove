import { execFile } from "node:child_process"
import { stat } from "node:fs/promises"
import { promisify } from "node:util"

const execFileAsync = promisify(execFile)

function isProbeable(repo: string): boolean {
  return !repo.startsWith("ssh://")
}

async function isGitWorkTree(repo: string): Promise<boolean> {
  try {
    const { stdout } = await execFileAsync("git", ["-C", repo, "rev-parse", "--is-inside-work-tree"])
    return stdout.trim() === "true"
  } catch {
    return false
  }
}

export async function routineRepoMissing(repo: string | undefined): Promise<boolean> {
  if (!repo || !isProbeable(repo)) return false
  return !(await stat(repo).catch(() => null))?.isDirectory()
}

export async function assertRoutineRepo(repo: string): Promise<void> {
  if (!isProbeable(repo)) return
  const entry = await stat(repo).catch(() => null)
  if (!entry?.isDirectory()) throw new Error(`repo does not exist: ${repo}`)
  if (!(await isGitWorkTree(repo))) throw new Error(`not a git repository: ${repo}`)
}

export async function assertRoutineBaseRef(repo: string, ref: string): Promise<void> {
  if (!ref || !isProbeable(repo)) return
  if (!(await isGitWorkTree(repo))) return
  try {
    await execFileAsync("git", ["-C", repo, "rev-parse", "--verify", "--quiet", `${ref}^{commit}`])
  } catch {
    throw new Error(`base branch does not resolve in ${repo}: ${ref}`)
  }
}
