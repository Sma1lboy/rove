import { installClaudeRemoteWorkspace } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/remote-workspace.ts"
import { remoteNotesFiles } from "@sma1lboy/rove-core/engine/core/engine-spec.ts"
import { homeDir } from "@sma1lboy/rove-core/env.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { forwardVerb, machineRequest, requireMachine } from "@sma1lboy/rove-core/machines/forward.ts"
import type { MachineEntry } from "@sma1lboy/rove-core/machines/registry.ts"
import { machineExecArgv } from "@sma1lboy/rove-core/machines/relay/exec-shim.ts"
import { machineMcp } from "@sma1lboy/rove-core/machines/remote-mcp.ts"
import {
  createRemoteLink,
  readRemoteWorkspace,
  remotePathKey,
  remoteWorkspaceDir,
  removeRemoteLink,
} from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import { noGithubInSandbox, sandboxGithubAllowed } from "@sma1lboy/rove-core/machines/sandbox.ts"
import { isWindowsPath } from "@sma1lboy/rove-core/machines/windows-remote.ts"
import { deriveTitleFromPrompt } from "@sma1lboy/rove-core/orchestrator/title.ts"
import type { ApiParams, SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { daemonOf } from "../handlers/handler-helpers.ts"
import { ApiError, type VerbContext, helpStep } from "../verbs/types.ts"
import { openDirSession, startDirSession } from "./add-dir-session.ts"

const LOCAL_ONLY = ["count", "agents", "fork", "workspace", "isolate-in", "worktree-only"]
const NEW_WORKTREE_FLAGS = ["branch", "base-branch", "clone", "allow-fork"]

export function checkAddOnMachine(ctx: VerbContext, forks = false): void {
  const { args } = ctx
  const inPlace = args.bool("no-worktree")
  const clash = [...LOCAL_ONLY, ...(inPlace ? NEW_WORKTREE_FLAGS : [])].find(
    (flag) => !(forks && flag === "fork") && args.str(flag) !== undefined,
  )
  const repos = args.list("repo")
  if (clash || repos.length > 1) {
    throw new ApiError(
      `--workspace-on takes one task in one repo on that machine: it conflicts with ${clash ? `--${clash}` : "a second --repo"}`,
      "CONFLICTING_FLAGS",
      helpStep("add"),
    )
  }
  const prompt = args.promptText()
  if (!prompt && !args.bool("start")) {
    throw new ApiError(
      "add would create a task with no agent: pass --prompt/--prompt-file for work, or --start for an idle engine",
      "EMPTY_SESSION",
      helpStep("add"),
    )
  }
}

export async function addOnMachine(ctx: VerbContext, alias: string, forced: ApiParams = {}): Promise<unknown> {
  checkAddOnMachine(ctx, forced.fork !== undefined)
  const { args } = ctx
  const daemon = daemonOf(ctx)
  const inPlace = args.bool("no-worktree")
  const repos = args.list("repo")
  const prompt = args.promptText()
  const entry = requireMachine(alias)
  const title = args.str("title") || (prompt ? deriveTitleFromPrompt(prompt) : "")
  const pass = (flag: string): ApiParams => {
    const value = args.str(flag)
    return value === undefined ? {} : { [flag]: value }
  }
  const repo = repos[0] ?? ""
  const placed = await placeThere(entry, repo, title, inPlace === true, {
    ...(forced.fork === undefined ? { repo } : {}),
    "worktree-only": true,
    ...(title ? { title } : {}),
    ...NEW_WORKTREE_FLAGS.reduce<ApiParams>((acc, flag) => Object.assign(acc, pass(flag)), {}),
    ...forced,
  })
  const { there, shared } = placed
  const undo = async () => {
    if (!shared) await forwardVerb(entry, "delete", { "task-id": there.taskId, wait: true, force: true })
  }

  let dir: string
  try {
    dir = await createRemoteLink({
      ws: {
        machine: alias,
        taskId: there.taskId,
        path: there.worktreePath,
        branch: there.task.branch,
        ...(there.task.repoId ? { repoId: there.task.repoId } : {}),
      },
      repo: there.task.repo,
      sshArgv: machineExecArgv(alias, entry),
      ...(entry.loginPath ? { loginPath: entry.loginPath } : {}),
      engineNotes: remoteNotesFiles(),
      mcp: machineMcp(alias).map((f) => f.server),
    })
  } catch (err) {
    await undo()
    throw placed.refused ?? new ApiError(errorMessage(err), "MACHINE_UNREACHABLE", { machine: alias })
  }

  let task: SerializedTask
  try {
    installClaudeRemoteWorkspace(dir)
    task = await openDirSession(ctx, daemon, dir, title, { remote: true })
  } catch (err) {
    if (!shared) removeRemoteLink(dir)
    await undo()
    throw err
  }
  const where = {
    machine: alias,
    remoteTaskId: there.taskId,
    remotePath: there.worktreePath,
    home: homeDir(),
    ...(placed.refused ? { worktree: false } : {}),
  }
  return startDirSession(ctx, daemon, task, dir, where)
}

interface There {
  readonly taskId: string
  readonly task: SerializedTask
  readonly worktreePath: string
}

interface Placed {
  readonly there: There
  readonly shared: boolean
  readonly refused?: ApiError
}

async function placeThere(
  entry: MachineEntry,
  repo: string,
  title: string,
  inPlace: boolean,
  cut: ApiParams,
): Promise<Placed> {
  const open = async (): Promise<Placed> => {
    const linked = await linkedCheckout(entry, repo)
    if (linked) return { there: linked, shared: true }
    const opened = await openCheckoutThere(entry, repo, title)
    const resolved = opened.worktreePath === repo ? undefined : await linkedCheckout(entry, opened.worktreePath)
    if (!resolved) return { there: opened, shared: false }
    await forwardVerb(entry, "delete", { "task-id": opened.taskId, wait: true, force: true })
    return { there: resolved, shared: true }
  }
  if (inPlace) return open()
  try {
    return { there: await cutWorktreeThere(entry, cut), shared: false }
  } catch (err) {
    if (!(err instanceof ApiError) || err.code !== "NOT_A_REPO" || !isAbsoluteThere(repo)) throw err
    const clash = NEW_WORKTREE_FLAGS.find((flag) => cut[flag] !== undefined)
    if (clash) {
      throw new ApiError(
        `--${clash} needs a git repository, and --repo ${repo} on "${entry.alias}" is not one: a session in a plain folder runs in the folder itself (run \`git init\` there, or drop --${clash})`,
        "NOT_A_REPO",
        helpStep("add"),
      )
    }
    return { ...(await open()), refused: err }
  }
}

const isAbsoluteThere = (path: string): boolean => isWindowsPath(path) || path.startsWith("/")

async function cutWorktreeThere(entry: MachineEntry, params: ApiParams): Promise<There> {
  const cut = await forwardVerb(entry, "add", params)
  if (!cut.ok) {
    const box = entry.sandbox
    const hint = box && cut.error.code === "CLONE_FAILED" && !sandboxGithubAllowed(box.provider)
    const message = hint && box ? `${cut.error.message} — ${noGithubInSandbox(box.provider)}` : cut.error.message
    throw new ApiError(message, cut.error.code, cut.error.data as Record<string, unknown> | undefined)
  }
  return cut.result as There
}

async function openCheckoutThere(entry: MachineEntry, repo: string, title: string): Promise<There> {
  if (!isAbsoluteThere(repo)) {
    throw new ApiError(
      `--workspace-on with --no-worktree takes the checkout's absolute path on "${entry.alias}" as --repo, not "${repo}"`,
      "BAD_FLAG",
      helpStep("add"),
    )
  }
  const { task } = await machineRequest<{ task: SerializedTask }>(entry, "task.openDir", {
    dir: repo,
    ...(title ? { title } : {}),
  })
  await machineRequest(entry, "task.worktreeOnly", { taskId: task.id, on: true })
  const repoId = task.repoId ?? (await repoIdThere(entry, repo))
  return { taskId: task.id, task: { ...task, ...(repoId ? { repoId } : {}) }, worktreePath: task.worktreePath || repo }
}

async function linkedCheckout(entry: MachineEntry, repo: string): Promise<There | undefined> {
  const ws = readRemoteWorkspace(remoteWorkspaceDir(entry.alias, repo, repo))
  if (!ws || ws.machine !== entry.alias || remotePathKey(ws.path) !== remotePathKey(repo)) return undefined
  const got = await forwardVerb(entry, "get-task", { "task-id": ws.taskId })
  if (!got.ok) {
    if (got.error.code === "TASK_NOT_FOUND") return undefined
    throw new ApiError(got.error.message, got.error.code, got.error.data as Record<string, unknown> | undefined)
  }
  const { task } = got.result as { task: SerializedTask }
  return { taskId: ws.taskId, task: { ...task, ...(ws.repoId ? { repoId: ws.repoId } : {}) }, worktreePath: ws.path }
}

async function repoIdThere(entry: MachineEntry, path: string): Promise<string | undefined> {
  const listed = await forwardVerb(entry, "repo-list", {})
  if (!listed.ok) return undefined
  const repos = (listed.result as { repos?: { id: string; checkouts: string[] }[] }).repos ?? []
  return repos.find((r) => r.checkouts.some((c) => remotePathKey(c) === remotePathKey(path)))?.id
}
