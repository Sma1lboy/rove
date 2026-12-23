import { type RepoTask, taskRepos } from "@sma1lboy/rove-daemon/task-tree.ts"
import { spawnCapture } from "../lib/node/process/background-poll"
import { readOnlyGitProcessEnv } from "../lib/node/process/git-env"
import { recordSpawn } from "../lib/node/process/spawn-profile"
import { readFirstNonEmptyRepoFile } from "../lib/node/repo-config-file.ts"

export interface PRPromptState {
  readonly branch: string
  readonly targetBranch: string
  readonly hasUpstream: boolean
  readonly dirtyCount: number
}

const GIT_TIMEOUT_MS = 5_000

const DEFAULT_PR_PROMPT_TEMPLATE = `The user likes the current state of the code.

{{dirtyCountSentence}}
The current branch is {{branch}}.
The target branch is {{targetBranch}}.

{{upstreamSentence}}
The user requested a PR.

Done means a pull request from this branch onto {{targetBranch}} is open and holds everything the user wants shipped, including any uncommitted changes. A skill you have for creating PRs, or instructions the user gave about commits and PRs, decide how; otherwise use \`gh pr create --base {{targetBranch}}\`.

Reviewers see the whole branch, so the description covers every change since it diverged from the target, not only this session's. Keep the title under 80 characters, and fill in the repository's pull request template if it has one.

If something blocks the PR, tell the user what it is rather than working around it.`

async function git(cwd: string, args: readonly string[]): Promise<string | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), GIT_TIMEOUT_MS)
  try {
    recordSpawn("tui.prPrompt", ["git", ...args], cwd)
    const out = await spawnCapture("git", args, {
      cwd,
      env: readOnlyGitProcessEnv(),
      signal: controller.signal,
    })
    if (controller.signal.aborted) return null
    if (out.status !== 0) return null
    return out.stdout.trim()
  } finally {
    clearTimeout(timer)
  }
}

async function currentBranch(cwd: string): Promise<string> {
  return (await git(cwd, ["rev-parse", "--abbrev-ref", "HEAD"])) || "HEAD"
}

async function targetBranch(cwd: string): Promise<string> {
  const out = await git(cwd, ["symbolic-ref", "refs/remotes/origin/HEAD", "--short"])
  if (!out) return "main"
  return out.startsWith("origin/") ? out.slice("origin/".length) : out
}

async function hasUpstream(cwd: string): Promise<boolean> {
  const out = await git(cwd, ["rev-parse", "--abbrev-ref", "@{u}"])
  return out !== null && out.length > 0
}

async function dirtyCount(cwd: string): Promise<number> {
  const out = await git(cwd, ["status", "--porcelain"])
  if (!out) return 0
  return out.split("\n").filter((line) => line.length > 0).length
}

export async function gatherPRPromptState(worktree: string): Promise<PRPromptState> {
  const [branch, target, upstream, dirty] = await Promise.all([
    currentBranch(worktree),
    targetBranch(worktree),
    hasUpstream(worktree),
    dirtyCount(worktree),
  ])
  return {
    branch,
    targetBranch: target,
    hasUpstream: upstream,
    dirtyCount: dirty,
  }
}

function dirtyCountSentence(n: number): string {
  if (n <= 0) return "There are no uncommitted changes."
  if (n === 1) return "There is 1 uncommitted change."
  return `There are ${n} uncommitted changes.`
}

function upstreamSentence(hasUpstreamValue: boolean): string {
  return hasUpstreamValue ? "The current branch tracks an upstream." : "There is no upstream branch yet."
}

export function renderPRPrompt(template: string, state: PRPromptState): string {
  const replacements: Record<string, string> = {
    branch: state.branch,
    targetBranch: state.targetBranch,
    dirtyCountSentence: dirtyCountSentence(state.dirtyCount),
    upstreamSentence: upstreamSentence(state.hasUpstream),
  }
  return template.replace(/\{\{([a-zA-Z][a-zA-Z0-9_]*)\}\}/g, (match, key: string) =>
    Object.hasOwn(replacements, key) ? (replacements[key] as string) : match,
  )
}

const PR_INSTRUCTION_FILENAME = "pr-instructions.md"

function loadTemplate(worktree: string): string {
  return readFirstNonEmptyRepoFile(worktree, PR_INSTRUCTION_FILENAME) ?? DEFAULT_PR_PROMPT_TEMPLATE
}

const DEFAULT_BRANCH = "the repository's default branch"

export function unreadPRPrompt(branch: string): string {
  const text = DEFAULT_PR_PROMPT_TEMPLATE.replace(
    "{{dirtyCountSentence}}",
    "Check `git status` for uncommitted changes.",
  )
    .replace("{{upstreamSentence}}\n", "")
    .replace(" --base {{targetBranch}}", "")
    .replaceAll("{{branch}}", () => branch)
    .replaceAll("{{targetBranch}}", () => DEFAULT_BRANCH)
  return `${text}\n\nIf this worktree has .rove/${PR_INSTRUCTION_FILENAME}, follow it.`
}

export async function buildPRPrompt(worktree: string, state?: PRPromptState): Promise<string> {
  const resolved = state ?? (await gatherPRPromptState(worktree))
  return renderPRPrompt(loadTemplate(worktree), resolved)
}

export function severalReposNote(task: Partial<RepoTask> | undefined): string {
  if (!task?.extraRepos?.length) return ""
  const repos = taskRepos({ id: "", repo: "", branch: "", ...task }).filter((repo) => repo.worktreePath)
  if (repos.length < 2) return ""
  const list = repos.map((repo) => `${repo.name} at ${repo.worktreePath} (branch ${repo.branch})`).join("; ")
  return ` This session has several repositories: ${list}. Do this separately in each one that has changes, against its own base branch, and say how each one went.`
}
