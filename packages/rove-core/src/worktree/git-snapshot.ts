import { spawnSync } from "node:child_process"
import * as fs from "node:fs"
import { t } from "../i18n"
import { gitInstallAdvice } from "../lib/node/process/git-install"
import { recordSpawn } from "../lib/node/process/spawn-profile"

export const DEFAULT_BASE_REF = "main"
export const GIT_MISSING = 127

function notAGitRepoReason(path: string): string {
  return `This folder isn't a git repository yet, and a task needs a git branch to work in. To fix it, turn ${path} into a repo:  git init && git add -A && git commit -m "init"  — then create the task again.`
}

function gitMissingReason(): string {
  return `${t("workspace.welcome.gitMissing")}: ${gitInstallAdvice()}`
}

function isBinaryMissing(out: { error?: Error & { code?: string } }): boolean {
  return out.error !== undefined && (out.error as { code?: string }).code === "ENOENT"
}

function git(
  repo: string,
  args: readonly string[],
): { status: number; stdout: string; missing: boolean; spawned: boolean } {
  try {
    recordSpawn("tui.gitSnapshot", ["git", ...args], repo)
    const out = spawnSync("git", args, {
      env: process.env,
      cwd: repo,
      encoding: "utf-8",
      timeout: 2000,
      stdio: ["ignore", "pipe", "ignore"],
    })
    return {
      status: out.status ?? 1,
      stdout: out.stdout ?? "",
      missing: isBinaryMissing(out) || out.status === GIT_MISSING,
      spawned: true,
    }
  } catch {
    return { status: 1, stdout: "", missing: false, spawned: false }
  }
}

function noCommitsReason(path: string): string {
  return `This repository has no commits yet, and a task branches off an existing commit. To fix it, make one in ${path}:  git add -A && git commit -m "init"  — then create the task again.`
}

function hasNoCommits(repo: string): boolean {
  return isUnborn(git(repo, ["rev-parse", "--verify", "HEAD"]))
}

export function validateRepoPath(repo: string): string | null {
  const trimmed = repo.trim()
  const early = pathProblem(trimmed)
  if (early !== undefined) return early
  const repoCheck = git(trimmed, ["rev-parse", "--git-dir"])
  return repoProblem(trimmed, repoCheck, () => hasNoCommits(trimmed))
}

export function isPlainFolder(repo: string): boolean {
  const trimmed = repo.trim()
  if (pathProblem(trimmed) !== undefined) return false
  const repoCheck = git(trimmed, ["rev-parse", "--git-dir"])
  return repoCheck.spawned && !repoCheck.missing && repoCheck.status !== 0
}

export type GitAnswer = ReturnType<typeof git>

export function pathProblem(trimmed: string): string | null | undefined {
  if (!trimmed) return "repo path is required"
  let stat: fs.Stats
  try {
    stat = fs.statSync(trimmed)
  } catch {
    return `path does not exist: ${trimmed}`
  }
  return stat.isDirectory() ? undefined : `not a directory: ${trimmed}`
}

export function repoProblem(trimmed: string, repoCheck: GitAnswer, unborn: () => boolean): string | null {
  if (repoCheck.missing) return gitMissingReason()
  if (repoCheck.status !== 0) return notAGitRepoReason(trimmed)
  return unborn() ? noCommitsReason(trimmed) : null
}

export function isUnborn(out: GitAnswer): boolean {
  return out.spawned && !out.missing && out.status !== 0
}

export function getCurrentBranch(repo: string): string | null {
  if (!repo) return null
  return branchOf(git(repo, ["rev-parse", "--abbrev-ref", "HEAD"]))
}

export function branchOf(out: GitAnswer): string | null {
  if (out.status !== 0) return null
  const name = out.stdout.trim()
  return !name || name === "HEAD" ? null : name
}

export function listLocalBranches(repo: string): string[] {
  if (!repo) return []
  return branchesOf(git(repo, ["for-each-ref", "--format=%(refname:short)", "refs/heads/"]))
}

export function branchesOf(out: GitAnswer): string[] {
  if (out.status !== 0) return []
  return out.stdout
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean)
    .sort((a, b) => {
      const score = (n: string) => (n === "main" ? 0 : n === "master" ? 1 : n === "develop" ? 2 : 3)
      const sa = score(a)
      const sb = score(b)
      if (sa !== sb) return sa - sb
      return a.localeCompare(b)
    })
}
