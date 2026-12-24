import { spawn } from "node:child_process"
import type { WorktreeChanges } from "../contracts/contracts.ts"
import { gitBinary } from "./git-binary.ts"
import { parsePorcelainRows } from "./git-porcelain.ts"
import { readHeadSha, resolveGitDirs } from "./worktree-probe.ts"

export function runGit(worktreePath: string, args: readonly string[], signal: AbortSignal): Promise<string | null> {
  return new Promise((resolve) => {
    let stdout = ""
    let settled = false
    const finish = (status: number | null) => {
      if (settled) return
      settled = true
      resolve(status === 0 ? stdout : null)
    }
    const child = spawn(gitBinary(), args.slice(), {
      cwd: worktreePath,
      stdio: ["ignore", "pipe", "ignore"],
      env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
      signal,
      killSignal: "SIGKILL",
    })
    child.stdout?.on("data", (chunk: Buffer | string) => {
      stdout += String(chunk)
    })
    child.on("error", () => finish(null))
    child.on("close", finish)
  })
}

async function countDrift(worktreePath: string, baseRef: string, signal: AbortSignal): Promise<AheadBehind | null> {
  return parseAheadBehind(
    await runGit(worktreePath, ["rev-list", "--left-right", "--count", `${baseRef}...HEAD`], signal),
  )
}

export interface AheadBehind {
  readonly behind: number
  readonly ahead: number
}

export function parseAheadBehind(stdout: string | null): AheadBehind | null {
  if (stdout === null) return null
  const parts = stdout.trim().split(/\s+/)
  if (parts.length !== 2) return null
  const behind = Number.parseInt(parts[0] ?? "", 10)
  const ahead = Number.parseInt(parts[1] ?? "", 10)
  if (!Number.isInteger(behind) || behind < 0 || !Number.isInteger(ahead) || ahead < 0) return null
  return { behind, ahead }
}

export function countPorcelain(stdout: string): { added: number; deleted: number } {
  let added = 0
  let deleted = 0
  for (const row of parsePorcelainRows(stdout)) {
    if (row.x === "D" || row.y === "D") deleted++
    else added++
  }
  return { added, deleted }
}

export async function runGitStatus(
  worktreePath: string,
  signal: AbortSignal,
  baseRef?: string,
): Promise<WorktreeChanges> {
  const stdout = await runGit(worktreePath, ["status", "--porcelain=v1"], signal)
  if (stdout === null) throw new Error("git status failed")
  const dirs = resolveGitDirs(worktreePath)
  const head = dirs ? readHeadSha(dirs) : null
  const counts = { ...countPorcelain(stdout), ...(head ? { head } : {}) }
  if (!baseRef) return counts
  const drift = await countDrift(worktreePath, baseRef, signal)
  return drift === null ? counts : { ...counts, ...drift }
}
