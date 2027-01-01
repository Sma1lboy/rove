import { sshRefusal } from "@sma1lboy/rove-daemon/ssh-session.ts"
import { protocolEntry } from "../engine/core/registry.ts"
import { ApiError } from "../lib/pure/api-error.ts"
import type { VendorId } from "../types/vendor.ts"

export interface HostRun {
  readonly status: number
  readonly stdout: Buffer
  readonly stderr: string
}

export interface MoveHost {
  readonly name: string
  run(argv: readonly string[], input?: Buffer): HostRun
  api<T = unknown>(verb: string, params: Record<string, unknown>): Promise<T>
  rpc<T = unknown>(method: string, payload: Record<string, unknown>): Promise<T>
}

export type TranscriptLocator = (vendor: string, sessionId: string, worktree: string, home: string) => string | null

export interface MoveOptions {
  readonly taskId: string
  readonly from: MoveHost
  readonly to: MoveHost
  readonly targetRepo?: string
  readonly dryRun?: boolean
  readonly deleteSource?: boolean
  readonly locateTranscript?: TranscriptLocator
}

interface MoveTab {
  readonly id: string
  readonly kind: string
  readonly vendor?: string | null
  readonly liveVendor?: string | null
  readonly sessionId?: string | null
}

export interface MoveTask {
  readonly id: string
  readonly title: string
  readonly repo?: string
  readonly kind: string
  readonly branch: string
  readonly worktreePath: string
  readonly vendor?: string
  readonly command?: string
  readonly extraRepos?: readonly unknown[]
  readonly sharesWorkspaceOf?: string
  readonly workspace?: unknown
}

export interface TaskView {
  readonly task: MoveTask
  readonly running: boolean | null
  readonly tabs?: readonly MoveTab[]
}

const fail = (code: string, message: string, data: Record<string, unknown> = {}) => new ApiError(message, code, data)

export function checkMovable(view: TaskView, from: string, to: string): void {
  const { task } = view
  if (from === to) throw fail("SAME_MACHINE", `task ${task.id} is already on ${to}`)
  if (view.running === true) {
    throw fail("TASK_RUNNING", `task ${task.id} has a running engine; stop it or wait until it is idle`, {
      hint: "interrupt or close its engine tabs, then retry",
    })
  }
  if (view.running === null) {
    throw fail("TASK_STATE_UNKNOWN", `could not tell whether task ${task.id} is running; refusing to move it`)
  }
  if ((task.extraRepos?.length ?? 0) > 0) {
    throw fail("MULTI_REPO_UNSUPPORTED", "session-move takes a task in one repo; this one spans several")
  }
  const ssh = sshRefusal(task, "session-move")
  if (ssh) throw fail("TASK_NOT_MOVABLE", ssh)
  if (task.kind !== "task" || task.sharesWorkspaceOf || task.workspace || !task.worktreePath) {
    throw fail("TASK_NOT_MOVABLE", `task ${task.id} does not own a local managed worktree`, {
      hint: "only a managed single-repo task (its own worktree and branch) can move",
    })
  }
}

export interface Transcript {
  readonly vendor: string
  readonly sessionId: string
  readonly path: string
}

export function engineTab(view: TaskView): { vendor: string; sessionId: string } | null {
  for (const tab of view.tabs ?? []) {
    if (tab.kind !== "engine" || !tab.sessionId) continue
    return { vendor: tab.liveVendor ?? tab.vendor ?? view.task.vendor ?? "claude", sessionId: tab.sessionId }
  }
  return null
}

export const engineTranscriptLocator: TranscriptLocator = (vendor, sessionId, worktree, home) =>
  protocolEntry(vendor as VendorId).history.transcriptFile?.(sessionId, worktree, home) ?? null

function git(host: MoveHost, cwd: string, args: readonly string[], input?: Buffer): string {
  const res = host.run(["git", "-C", cwd, ...args], input)
  if (res.status !== 0) {
    throw fail("GIT_FAILED", `${host.name}: git ${args[0]} failed: ${res.stderr.trim() || `exit ${res.status}`}`, {
      machine: host.name,
    })
  }
  return res.stdout.toString("utf8").trim()
}

function tryGit(host: MoveHost, cwd: string, args: readonly string[]): string | null {
  const res = host.run(["git", "-C", cwd, ...args])
  return res.status === 0 ? res.stdout.toString("utf8").trim() : null
}

function homeOf(host: MoveHost): string {
  const res = host.run(["printenv", "HOME"])
  const home = res.stdout.toString("utf8").trim()
  if (res.status !== 0 || !home) throw fail("HOST_FAILED", `${host.name}: cannot read $HOME`)
  return home
}

function changedFiles(host: MoveHost, worktree: string): number {
  const names = git(host, worktree, ["diff", "--name-only", "--no-renames", "HEAD", snapshotCommit(host, worktree)])
  return names.split("\n").filter(Boolean).length
}

export interface SourceFacts {
  readonly branch: string
  readonly head: string
  readonly origin?: string
  readonly root?: string
  readonly changedFiles: number
  readonly unpushedCommits: number
  readonly transcript: Transcript | null
}

function readSource(opts: MoveOptions, view: TaskView): SourceFacts {
  const { from } = opts
  const wt = view.task.worktreePath
  if (tryGit(from, wt, ["rev-parse", "--git-dir"]) === null) {
    throw fail("NOT_A_GIT_REPO", `${from.name}: ${wt} is not a git worktree`)
  }
  const branch = tryGit(from, wt, ["symbolic-ref", "--short", "HEAD"])
  if (!branch) throw fail("DETACHED_HEAD", `task ${view.task.id} is not on a branch; check one out first`)
  const head = git(from, wt, ["rev-parse", "HEAD"])
  const origin = tryGit(from, wt, ["remote", "get-url", "origin"]) ?? undefined
  const root = tryGit(from, wt, ["rev-list", "--max-parents=0", "HEAD"])?.split("\n").filter(Boolean).sort()[0]
  const unpushed = Number.parseInt(git(from, wt, ["rev-list", "--count", "HEAD", "--not", "--remotes"]), 10) || 0
  return {
    branch,
    head,
    ...(origin ? { origin } : {}),
    ...(root ? { root } : {}),
    changedFiles: changedFiles(from, wt),
    unpushedCommits: unpushed,
    transcript: findTranscript(opts, view),
  }
}

function findTranscript(opts: MoveOptions, view: TaskView): Transcript | null {
  const tab = engineTab(view)
  const locate = opts.locateTranscript ?? engineTranscriptLocator
  if (!tab) return null
  const path = locate(tab.vendor, tab.sessionId, view.task.worktreePath, homeOf(opts.from))
  if (!path || opts.from.run(["test", "-f", path]).status !== 0) return null
  return { ...tab, path }
}

async function resolveTargetRepo(opts: MoveOptions, facts: SourceFacts): Promise<string> {
  let repo = opts.targetRepo
  if (!repo) {
    const { normalizeRemoteUrl } = await import("./repo-identity.ts")
    const found = await opts.to.api<{ repo?: string | null }>("repo-match", {
      ...(facts.origin ? { origin: normalizeRemoteUrl(facts.origin) } : {}),
      ...(facts.root ? { root: facts.root } : {}),
    })
    repo = found.repo ?? undefined
  }
  if (!repo) {
    throw fail("NO_REMOTE_CHECKOUT", `${opts.to.name} has no checkout of this repo`, {
      hint: `clone it on ${opts.to.name} (or pass --target-repo with its path there), then retry`,
    })
  }
  if (tryGit(opts.to, repo, ["rev-parse", "--git-dir"]) === null) {
    throw fail("NOT_A_GIT_REPO", `${opts.to.name}: ${repo} is not a git repository`)
  }
  if (tryGit(opts.to, repo, ["rev-parse", "--verify", "--quiet", `refs/heads/${facts.branch}`]) !== null) {
    throw fail("BRANCH_EXISTS", `${opts.to.name} already has a branch ${facts.branch} in ${repo}`, {
      hint: `rename the task's branch first (rove api update --task-id … --branch <new>), or remove it on ${opts.to.name}`,
    })
  }
  return repo
}

export interface MoveResult {
  readonly dryRun: boolean
  readonly from: string
  readonly to: string
  readonly sourceTaskId: string
  readonly targetRepo: string
  readonly branch: string
  readonly head: string
  readonly commits: number
  readonly changedFiles: number
  readonly transcriptFound: boolean
  readonly transcriptMoved?: boolean
  readonly transcriptNote?: string
  readonly targetTaskId?: string
  readonly targetWorktree?: string
  readonly sourceDeleted?: boolean
  readonly nextCommandArgs?: readonly string[]
}

const moveRef = (taskId: string) => `refs/rove/move/${taskId}`

export function snapshotCommit(host: MoveHost, worktree: string): string {
  const index = git(host, worktree, ["rev-parse", "--path-format=absolute", "--git-path", "rove-move-index"])
  const withIndex = (args: readonly string[]) => {
    const res = host.run(["env", `GIT_INDEX_FILE=${index}`, "git", "-C", worktree, ...args])
    if (res.status !== 0) throw fail("GIT_FAILED", `${host.name}: git ${args[0]} failed: ${res.stderr.trim()}`)
    return res.stdout.toString("utf8").trim()
  }
  try {
    withIndex(["read-tree", "HEAD"])
    withIndex(["add", "-A"])
    const tree = withIndex(["write-tree"])
    return git(host, worktree, [
      "-c",
      "user.name=Rove",
      "-c",
      "user.email=rove@localhost",
      "commit-tree",
      tree,
      "-p",
      "HEAD",
      "-m",
      "rove session-move snapshot",
    ])
  } finally {
    host.run(["rm", "-f", index])
  }
}

export function exportBundle(host: MoveHost, worktree: string, taskId: string): Buffer {
  const ref = moveRef(taskId)
  git(host, worktree, ["update-ref", ref, snapshotCommit(host, worktree)])
  try {
    const res = host.run(["git", "-C", worktree, "bundle", "create", "-", ref, "--not", "--remotes"])
    if (res.status !== 0) throw fail("GIT_FAILED", `${host.name}: git bundle failed: ${res.stderr.trim()}`)
    return res.stdout
  } finally {
    host.run(["git", "-C", worktree, "update-ref", "-d", ref])
  }
}

function writeFile(host: MoveHost, path: string, bytes: Buffer): void {
  const res = host.run(["sh", "-c", 'mkdir -p "$(dirname "$1")" && cat > "$1"', "sh", path], bytes)
  if (res.status !== 0) throw fail("HOST_FAILED", `${host.name}: cannot write ${path}: ${res.stderr.trim()}`)
}

function readFile(host: MoveHost, path: string): Buffer {
  const res = host.run(["cat", path])
  if (res.status !== 0) throw fail("HOST_FAILED", `${host.name}: cannot read ${path}: ${res.stderr.trim()}`)
  return res.stdout
}

export function importBundle(host: MoveHost, repo: string, taskId: string, branch: string, bundle: Buffer): void {
  const file = host.run(["mktemp"]).stdout.toString("utf8").trim()
  if (!file) throw fail("HOST_FAILED", `${host.name}: mktemp failed`)
  try {
    writeFile(host, file, bundle)
    if (tryGit(host, repo, ["bundle", "verify", "-q", file]) === null) {
      host.run(["git", "-C", repo, "fetch", "--quiet", "origin"])
      if (tryGit(host, repo, ["bundle", "verify", "-q", file]) === null) {
        throw fail("BUNDLE_BASE_MISSING", `${host.name}: ${repo} lacks the commits this branch is based on`, {
          hint: "push the base branch (or fetch it there), then retry",
        })
      }
    }
    const ref = moveRef(taskId)
    git(host, repo, ["fetch", "--quiet", file, `${ref}:${ref}`])
    git(host, repo, ["branch", branch, `${ref}^`])
  } finally {
    host.run(["rm", "-f", file])
  }
}

export function applySnapshot(host: MoveHost, worktree: string, taskId: string): void {
  const ref = moveRef(taskId)
  const patch = host.run(["git", "-C", worktree, "diff", "--binary", "HEAD", ref])
  if (patch.status !== 0) throw fail("GIT_FAILED", `${host.name}: git diff failed: ${patch.stderr.trim()}`)
  if (patch.stdout.length > 0) git(host, worktree, ["apply", "--whitespace=nowarn"], patch.stdout)
  host.run(["git", "-C", worktree, "update-ref", "-d", ref])
}

export async function moveSession(opts: MoveOptions): Promise<MoveResult> {
  const { from, to, taskId } = opts
  const view = await from.api<TaskView>("get-task", { "task-id": taskId })
  checkMovable(view, from.name, to.name)
  const facts = readSource(opts, view)
  const targetRepo = await resolveTargetRepo(opts, facts)
  const plan = {
    from: from.name,
    to: to.name,
    sourceTaskId: taskId,
    targetRepo,
    branch: facts.branch,
    head: facts.head,
    commits: facts.unpushedCommits,
    changedFiles: facts.changedFiles,
    transcriptFound: facts.transcript !== null,
  }
  if (opts.dryRun) return { dryRun: true, ...plan }

  const bundle = exportBundle(from, view.task.worktreePath, taskId)
  importBundle(to, targetRepo, taskId, facts.branch, bundle)
  let created: { taskId: string; worktreePath: string } | undefined
  try {
    created = await to.api<{ taskId: string; worktreePath: string }>("add", {
      repo: targetRepo,
      branch: facts.branch,
      title: view.task.title,
      "worktree-only": true,
      "no-parent": true,
      ...(view.task.command ? { command: view.task.command } : {}),
    })
    applySnapshot(to, created.worktreePath, taskId)
    const head = git(to, created.worktreePath, ["rev-parse", "HEAD"])
    const changed = changedFiles(to, created.worktreePath)
    if (head !== facts.head || changed !== facts.changedFiles) {
      throw fail("MOVE_VERIFY_FAILED", `${to.name}: the moved worktree does not match the source`, {
        expected: { head: facts.head, changedFiles: facts.changedFiles },
        actual: { head, changedFiles: changed },
      })
    }
  } catch (err) {
    to.run(["git", "-C", targetRepo, "update-ref", "-d", moveRef(taskId)])
    if (created) await to.api("delete", { "task-id": created.taskId, force: true, wait: true }).catch(() => undefined)
    to.run(["git", "-C", targetRepo, "branch", "-D", facts.branch])
    throw err
  }

  const transcript = await moveTranscript(opts, facts.transcript, created.taskId, created.worktreePath)
  let sourceDeleted = false
  if (opts.deleteSource) {
    await from.api("delete", { "task-id": taskId, force: true, wait: true })
    sourceDeleted = true
  }
  return {
    dryRun: false,
    ...plan,
    ...transcript,
    targetTaskId: created.taskId,
    targetWorktree: created.worktreePath,
    sourceDeleted,
    nextCommandArgs: transcript.transcriptMoved
      ? ["api", "tab-revive", "--task-id", created.taskId, "--tab", "tab-1", "--machine", to.name]
      : ["api", "send", "--task-id", created.taskId, "--machine", to.name, "--prompt", "…"],
  }
}

async function moveTranscript(
  opts: MoveOptions,
  found: Transcript | null,
  targetTaskId: string,
  targetWorktree: string,
): Promise<{ transcriptMoved: boolean; transcriptNote?: string }> {
  if (!found) return { transcriptMoved: false, transcriptNote: "no transcript found for this task's engine session" }
  const locate = opts.locateTranscript ?? engineTranscriptLocator
  const dest = locate(found.vendor, found.sessionId, targetWorktree, homeOf(opts.to))
  if (!dest)
    return { transcriptMoved: false, transcriptNote: `${found.vendor} does not say where it keeps transcripts` }
  try {
    writeFile(opts.to, dest, readFile(opts.from, found.path))
    const state = {
      tabs: [
        { kind: "engine", id: "tab-1", title: null, ordinal: 1, vendor: found.vendor, sessionId: found.sessionId },
      ],
      activeId: "tab-1",
      nextOrdinal: 2,
    }
    await opts.to.rpc("tabs.apply", { taskId: targetTaskId, ops: [{ op: "seed", state }] })
    return { transcriptMoved: true }
  } catch (err) {
    return { transcriptMoved: false, transcriptNote: err instanceof Error ? err.message : String(err) }
  }
}
