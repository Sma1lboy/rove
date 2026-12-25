import { existsSync, realpathSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, extname, join, sep } from "node:path"
import { execHostForWorktreePath } from "@sma1lboy/rove-core/exec/resolve.ts"
import {
  type CIFailingCheck,
  type CIFailingChecksRead,
  buildCIPromptForWorktree,
} from "@sma1lboy/rove-core/github/ci-prompt.ts"
import { buildPRPrompt, severalReposNote, unreadPRPrompt } from "@sma1lboy/rove-core/github/pr-prompt.ts"
import {
  expandHome,
  filterSubdirs,
  isExistingDir,
  isGitDir,
  listSubdirs,
  normalizePastedPath,
  splitPathForDirSuggest,
  stripTrailingSlash,
} from "@sma1lboy/rove-core/lib/node/path-helpers.ts"
import { openExternally, revealInFileManager } from "@sma1lboy/rove-core/lib/node/process/open-path-external.ts"
import type { TaskTabRow } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import type { TabsState } from "@sma1lboy/rove-core/tabs/terminal-tab-shapes.ts"
import { moveTab } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import {
  type WorktreeOpener,
  detectWorktreeOpener,
  openWorktree,
} from "@sma1lboy/rove-core/worktree/worktree-opener.ts"
import type { SyncRepoResult } from "@sma1lboy/rove-daemon/daemon/contracts/land-contracts.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import type { SharedTabs, TabOp } from "@sma1lboy/rove-daemon/daemon/stores/tabs-ops.ts"
import { syncFailure } from "@sma1lboy/rove-daemon/daemon/worktree/sync-failure.ts"
import { BridgeError, optStr } from "../../transport/protocol.ts"
import { codeWorktree, flag, isAbsPath, oneOf, tabId, taskId } from "../args.ts"
import { attempt, machineOf } from "../machines/machine-outcome.ts"
import type { Args, BridgeApi, OpContext, OpTable } from "../types.ts"
import { engineInputHasText } from "./input-typed.ts"
import { effortLevel, engineId, model, optEffort, optModel, taskOpDeps } from "./tasks-shared.ts"

const SUBDIR_CAP = 200
const PATH_MAX = 1000

export interface TaskOpsDeps {
  homeDir(): string
  buildCIPrompt: typeof buildCIPromptForWorktree
  prPrompt(worktree: string): Promise<string>
  inputTyped: typeof engineInputHasText
  reorderTab(taskId: string, tabId: string, delta: -1 | 1, api: BridgeApi): Promise<boolean>
  openExternal(absPath: string): void
  reveal(absPath: string): void
  detectOpener(): WorktreeOpener | null
  openWorktree(path: string, opener: WorktreeOpener): boolean
  exists(path: string): boolean
  canonical(path: string): string | null
  runnable(path: string): boolean
  isDir(path: string): boolean
}

export async function reorderDaemonTab(taskId: string, tab: string, delta: -1 | 1, api: BridgeApi): Promise<boolean> {
  const { state } = await api.rpc<{ state: SharedTabs | null }>("tabs.get", { taskId })
  if (!state || !Array.isArray(state.tabs)) return false
  const current = { ...state, activeId: state.activeId ?? "" } as unknown as TabsState
  const next = moveTab(current, tab, delta)
  if (next === current) return false
  const ops: TabOp[] = [{ op: "order", ids: next.tabs.map((t) => t.id) }]
  await api.rpc("tabs.apply", { taskId, ops })
  return true
}

function canonical(path: string): string | null {
  try {
    return realpathSync(path)
  } catch {
    return null
  }
}

function runnable(path: string): boolean {
  const info = statSync(path)
  return !info.isFile() || (info.mode & 0o111) !== 0
}

const OPENABLE = new Set(
  "pdf png jpg jpeg gif webp bmp tif tiff heic svg ico mp3 wav m4a aac flac ogg mp4 m4v mov webm mkv avi ttf otf".split(
    " ",
  ),
)

const realDeps: TaskOpsDeps = {
  openExternal: openExternally,
  reveal: revealInFileManager,
  detectOpener: detectWorktreeOpener,
  openWorktree,
  exists: existsSync,
  canonical,
  runnable,
  isDir: (path) => statSync(path).isDirectory(),
  homeDir: homedir,
  buildCIPrompt: buildCIPromptForWorktree,
  prPrompt: buildPRPrompt,
  inputTyped: engineInputHasText,
  reorderTab: reorderDaemonTab,
}

function typedPath(args: Args, name: string): string {
  const v = args[name]
  if (typeof v !== "string" || v.length > PATH_MAX || v.includes("\0")) {
    throw new BridgeError("BAD_ARGS", `${name} must be a path`)
  }
  const trimmed = v.trim()
  if (!(isAbsPath(trimmed) || trimmed.startsWith("~"))) {
    throw new BridgeError("BAD_ARGS", `${name} must be absolute or start with ~`)
  }
  return trimmed
}

async function probeThere(api: OpContext["api"], machine: string, a: Args) {
  const repo = typeof a.path === "string" ? a.path.trim() : ""
  if (!(isAbsPath(repo) || isAbsPath(repo, "win32")) || repo.length > PATH_MAX || repo.includes("\0")) {
    throw new BridgeError("BAD_ARGS", "path must be absolute on that machine")
  }
  const out = await attempt(
    api.verb<{ repo: string | null; folder?: boolean }>("repo-match", [flag("path", repo)], machine),
  )
  if (!out.ok && out.reason === "denied") return { ok: true, repo, denied: true, branches: [], current: null }
  if (!out.ok || out.result.repo) return { ok: true, repo, branches: [], current: null }
  if (out.result.folder) return { ok: true, repo, git: false, branches: [], current: null }
  return { ok: false, repo, reason: `path does not exist: ${repo}` }
}

function clearable(args: Args, name: string, check: (a: Args, n: string) => string): string | undefined {
  const v = args[name]
  if (v === undefined || v === null) return undefined
  return v === "" ? "" : check(args, name)
}

async function codeOf(ctx: OpContext, id: string) {
  const { task, worktree, away } = await codeWorktree<{
    worktreePath?: string
    repo?: string
    branch?: string
    extraRepos?: SerializedTask["extraRepos"]
    prStatus?: SerializedTask["prStatus"]
  }>(ctx.api, id)
  const { branch = "", prStatus } = task
  return {
    worktree,
    away,
    branch,
    prNumber: prStatus?.number,
    baseRef: prStatus?.baseRef,
    repos: severalReposNote(task),
  }
}

const PR_PROMPT_KINDS = ["commit", "createPR", "conflicts", "landConflicts", "comments", "behind"] as const

function conflictsPrompt(pr: string, base: string): string {
  return `${pr} has merge conflicts with ${base}. Fetch, merge ${base} into this branch, resolve every conflict keeping the intent of both sides, run the project's checks, then commit the merge and push.`
}

async function landConflictsPrompt(ctx: OpContext, id: string): Promise<string> {
  const { result } = await ctx.api.rpc<{
    result: { landedOn: string; baseDir: string; repos?: readonly { name: string; conflicts?: readonly string[] }[] }
  }>("task.landPreflight", {
    taskId: id,
  })
  const { landedOn, baseDir, repos = [] } = result
  const repo = repos.length > 1 ? repos.find((row) => row.conflicts)?.name : undefined
  const where = repo ? `this session's worktree of the ${repo} repository` : "this worktree"
  return `${repo ? `The branch in ${where}` : "This branch"} has merge conflicts with the local branch ${landedOn}, which is checked out at ${baseDir}. Leave that checkout alone. In ${where}, commit anything uncommitted, run \`git merge ${landedOn}\`, resolve every conflict keeping the intent of both sides, run the project's checks, then commit the merge. Do not push.`
}

function behindPrompt(pr: string, base: string): string {
  return `${pr} is behind ${base} and has to be brought up to date before it can merge. Fetch, merge ${base} into this branch, resolve any conflict keeping the intent of both sides, run the project's checks, then push.`
}

function commentsPrompt(pr: string): string {
  return `${pr} has review feedback to address. Read it with \`gh pr view --comments\` and \`gh api repos/{owner}/{repo}/pulls/<number>/comments\`, make a change for each point (reply only where you disagree and say why), run the project's checks, then commit and push.`
}

const COMMIT_PROMPT =
  "Commit the uncommitted changes in this worktree. Review them with `git status` and `git diff`, split them into logical commits when they are unrelated, write each message in the style of this repo's recent `git log`, and do not push."

function relativePath(a: Args): string {
  const rel = optStr(a, "path") ?? ""
  if (!rel || rel.length > PATH_MAX || rel.startsWith("/") || rel.includes("\0") || rel.split(/[\\/]/).includes("..")) {
    throw new BridgeError("BAD_ARGS", "path must be relative to the worktree")
  }
  return rel
}

const typedCd = (dir: string) => `cd -- '${dir.replaceAll("'", "'\\''")}'`

async function confinedPath(deps: TaskOpsDeps, a: Args, api: BridgeApi): Promise<string> {
  const rel = relativePath(a)
  const away = api.machineOf?.(taskId(a))
  if (away !== undefined)
    throw new BridgeError("MACHINE_UNSUPPORTED", "that file is on another machine", { machine: away })
  const got = await api.verb<{ task: { worktreePath?: string | null } }>("get-task", [flag("task-id", taskId(a))])
  const worktree = got.task.worktreePath
  if (!worktree) throw new BridgeError("NO_WORKTREE", "this task has no worktree yet")
  if (execHostForWorktreePath(worktree).isRemote)
    throw new BridgeError("MACHINE_UNSUPPORTED", "that file is on another machine")
  const root = deps.canonical(worktree)
  const abs = deps.canonical(join(worktree, rel))
  if (!root || !abs) throw new BridgeError("NOT_FOUND", `${rel} does not exist`)
  if (abs !== root && !abs.startsWith(root.endsWith(sep) ? root : root + sep)) {
    throw new BridgeError("BAD_ARGS", "path is outside the worktree")
  }
  return abs
}

async function readFailingChecksPrompt(
  deps: TaskOpsDeps,
  ctx: OpContext,
  id: string,
  worktree: string,
  branch: string,
  prNumber: number | undefined,
) {
  const read = await ctx.api.rpc<{
    checks?: readonly CIFailingCheck[]
    totalFailing?: number
    unavailable?: { reason: string; detail: string }
  }>("pr.failingChecks", { taskId: id })
  const checks = read.checks ?? []
  if (read.unavailable) return { outcome: "unavailable" as const, detail: read.unavailable.detail }
  if (checks.length === 0) return { outcome: "none" as const }
  const state: CIFailingChecksRead = { checks, totalFailing: read.totalFailing ?? checks.length }
  const prompt = await deps.buildCIPrompt(worktree, {
    branch: branch || "HEAD",
    ...(prNumber === undefined ? {} : { prNumber }),
    ...state,
  })
  return { outcome: "ok" as const, prompt }
}

async function runTaskFixChecks(deps: TaskOpsDeps, a: Args, ctx: OpContext) {
  const id = taskId(a)
  const { worktree, branch, prNumber } = await codeOf(ctx, id)
  const built = await readFailingChecksPrompt(deps, ctx, id, worktree, branch, prNumber)
  if (built.outcome !== "ok") return built
  const tab = a.tabId === undefined || a.tabId === null ? undefined : tabId(a)
  if (!ctx.api.machineOf?.(id)) {
    const { tasks } = await ctx.api.rpc<{ tasks: SerializedTask[] }>("task.list")
    const { tabs = [] } = await ctx.api.verb<{ tabs?: readonly TaskTabRow[] }>("get-task", [flag("task-id", id)])
    if (await deps.inputTyped(tasks, tabs, id, tab))
      throw new BridgeError(
        "INPUT_TYPED",
        "The agent's input has text you have not sent. Send or clear it, then try again.",
      )
  }
  const argv = [flag("task-id", id), "--plain", flag("prompt", built.prompt)]
  if (tab) argv.push(flag("tab", tab))
  await ctx.api.verb("send", argv)
  return { outcome: "sent" }
}

async function runTaskPrompt(deps: TaskOpsDeps, a: Args, ctx: OpContext) {
  const id = taskId(a)
  const kind = oneOf(a, "kind", PR_PROMPT_KINDS)
  const { worktree, away, branch, prNumber, baseRef, repos } = await codeOf(ctx, id)
  const pr = prNumber === undefined ? "This task's PR" : `PR #${prNumber}`
  if (kind === "createPR") {
    return { outcome: "ok", prompt: (away ? unreadPRPrompt(branch) : await deps.prPrompt(worktree)) + repos }
  }
  if (kind === "commit") return { outcome: "ok", prompt: COMMIT_PROMPT + repos }
  if (kind === "conflicts") return { outcome: "ok", prompt: conflictsPrompt(pr, baseRef || "its base branch") }
  if (kind === "behind") return { outcome: "ok", prompt: behindPrompt(pr, baseRef || "its base branch") }
  if (kind === "landConflicts") return { outcome: "ok", prompt: await landConflictsPrompt(ctx, id) }
  return { outcome: "ok", prompt: commentsPrompt(pr) }
}

async function runTaskOpenEditor(deps: TaskOpsDeps, a: Args, api: BridgeApi) {
  const id = taskId(a)
  const got = await api.verb<{ task: { worktreePath?: string | null } }>("get-task", [flag("task-id", id)])
  let path = got.task.worktreePath ?? ""
  if (!path || !deps.exists(path)) {
    const made = await api.verb<{ worktreePath?: string }>("ensure-worktree", [flag("task-id", id)])
    path = made.worktreePath ?? ""
  }
  if (!path || !deps.exists(path)) throw new BridgeError("NO_WORKTREE", "this task has no worktree on disk")
  const opener = deps.detectOpener()
  if (!opener) return { outcome: "noEditor" }
  if (!deps.openWorktree(path, opener)) return { outcome: "failed", label: opener.label }
  return { outcome: "opened", label: opener.label }
}

async function runTaskOpenScratch(deps: TaskOpsDeps, a: Args, ctx: OpContext) {
  const home = deps.homeDir()
  const picked = optStr(a, "engine") === undefined ? undefined : await engineId(a, "engine", ctx)
  const mdl = optModel(a)
  const effort = optEffort(a)
  const title = optStr(a, "title")
  const res = await ctx.api.rpc<{ taskId: string }>("task.openDir", {
    dir: home,
    noProject: true,
    vendor: picked ?? taskOpDeps.preferredEngine(),
    ...(mdl ? { model: mdl } : {}),
    ...(effort ? { effort } : {}),
    ...(title ? { title } : {}),
  })
  if (picked) taskOpDeps.rememberEngine(picked)
  return { taskId: res.taskId }
}

async function terminalFolder(deps: TaskOpsDeps, a: Args, api: BridgeApi): Promise<string[]> {
  if (api.machineOf?.(taskId(a)) !== undefined) {
    const rel = relativePath(a)
    return [`${typedCd(rel)} 2>/dev/null || ${typedCd(dirname(rel))}`]
  }
  const abs = await confinedPath(deps, a, api)
  const rel = relativePath(a)
  const dir = deps.isDir(abs) ? rel : dirname(rel)
  return dir === "." ? [] : [typedCd(dir)]
}

async function runFileOpenTerminal(deps: TaskOpsDeps, a: Args, api: BridgeApi) {
  const id = taskId(a)
  const rel = (optStr(a, "path") ?? "").replace(/\/+$/, "")
  if ([...rel].some((ch) => ch < " " || ch === "\x7f"))
    throw new BridgeError("BAD_ARGS", "path has a control character")
  const extra = (await terminalFolder(deps, { ...a, path: rel }, api)).map((typed) => flag("type", typed))
  const opened = await api.verb<{ tabId?: string }>("tab-new", [flag("task-id", id), flag("kind", "shell"), ...extra])
  if (!opened.tabId) throw new BridgeError("SESSION_FAILED", "the shell tab did not open")
  return { tabId: opened.tabId }
}

async function runRepoProbe(a: Args, api: BridgeApi) {
  const machine = machineOf(a)
  if (machine) return probeThere(api, machine, a)
  const repo = stripTrailingSlash(expandHome(typedPath(a, "path")))
  const reason = await taskOpDeps.validateRepoPath(repo)
  if (reason && taskOpDeps.isDirectory(repo)) return { ok: true, repo, git: false, branches: [], current: null }
  if (reason) return { ok: false, repo, reason }
  const [branches, current] = await Promise.all([taskOpDeps.listLocalBranches(repo), taskOpDeps.getCurrentBranch(repo)])
  const out: Record<string, unknown> = { ok: true, repo, branches, current }
  if (a.adoptable === true) {
    const found = await api.rpc<{ worktrees?: readonly unknown[] }>("worktree.discoverAdoptable", { repo })
    out.worktrees = found.worktrees ?? []
  }
  return out
}

async function runTaskSyncBase(a: Args, api: BridgeApi) {
  const res = await api.rpc<{
    result: { baseRef: string; alreadyCurrent: boolean; repos?: readonly SyncRepoResult[] }
  }>("task.syncBase", { taskId: taskId(a) })
  const failed = syncFailure(res.result.repos)
  if (failed) throw new Error(failed.message)
  return { baseRef: res.result.baseRef, alreadyCurrent: res.result.alreadyCurrent === true }
}

async function runTaskSetEngine(a: Args, ctx: OpContext) {
  const id = taskId(a)
  const vendor = await engineId(a, "engine", ctx)
  const effort = clearable(a, "effort", (args, n) => effortLevel(args, n))
  const mdl = clearable(a, "model", (args, n) => model(args, n))
  await ctx.api.rpc("task.setVendor", {
    taskId: id,
    vendor,
    ...(effort === undefined ? {} : { effort }),
    ...(mdl === undefined ? {} : { model: mdl }),
  })
  return {}
}

async function runFileOpenExternal(deps: TaskOpsDeps, a: Args, api: BridgeApi) {
  const abs = await confinedPath(deps, a, api)
  if (!OPENABLE.has(extname(abs).slice(1).toLowerCase()) || deps.runnable(abs)) {
    throw new BridgeError("NOT_OPENABLE", "only images, audio, video, PDFs and fonts open in the system app")
  }
  deps.openExternal(abs)
  return {}
}

function runFsSubdirs(deps: TaskOpsDeps, a: Args) {
  const path = typedPath({ ...a, path: typeof a.path === "string" ? normalizePastedPath(a.path) : a.path }, "path")
  const split = splitPathForDirSuggest(path)
  const names = filterSubdirs(listSubdirs(split.base), split.filter).slice(0, SUBDIR_CAP)
  const whole = stripTrailingSlash(expandHome(path))
  return {
    base: split.base,
    home: deps.homeDir(),
    names,
    git: names.filter((name) => isGitDir(split.base + name)),
    dir: isExistingDir(whole) ? whole : null,
  }
}

export function taskOps(deps: TaskOpsDeps = realDeps): OpTable {
  return {
    "task.landPreflight": {
      kind: "read",
      destructive: false,
      wraps: "rpc task.landPreflight",
      async run(a, { api }) {
        const res = await api.rpc<{ result: unknown }>("task.landPreflight", {
          taskId: taskId(a),
          ...(a.prs === true ? { prs: true } : {}),
        })
        return res.result
      },
    },
    "task.syncBase": {
      kind: "write",
      destructive: false,
      wraps: "rpc task.syncBase (merge base into the worktree)",
      run: (a, { api }) => runTaskSyncBase(a, api),
    },
    "task.fixChecks": {
      kind: "write",
      destructive: false,
      wraps: "rpc pr.failingChecks + buildCIPromptForWorktree + rove api send --plain",
      run: (a, ctx) => runTaskFixChecks(deps, a, ctx),
    },
    "task.prompt": {
      kind: "read",
      destructive: false,
      wraps:
        "buildPRPrompt | rpc task.landPreflight (landConflicts) | fixed text (commit, conflicts, comments, behind); returns the prompt, sends nothing",
      run: (a, ctx) => runTaskPrompt(deps, a, ctx),
    },
    "task.openEditor": {
      kind: "write",
      destructive: false,
      wraps: "helpers detectWorktreeOpener + openWorktree (the TUI's `o`) on the task's worktree, via ensure-worktree",
      run: (a, { api }) => runTaskOpenEditor(deps, a, api),
    },
    "task.openScratch": {
      kind: "write",
      destructive: false,
      wraps: "rpc task.openDir {dir: $HOME, noProject: true}",
      run: (a, ctx) => runTaskOpenScratch(deps, a, ctx),
    },
    "task.setEngine": {
      kind: "write",
      destructive: false,
      wraps: "rpc task.setVendor (engine + reasoning level + model; '' clears)",
      run: (a, ctx) => runTaskSetEngine(a, ctx),
    },
    "tab.move": {
      kind: "write",
      destructive: false,
      wraps: "rpc tabs.apply order (the TUI's moveTab on tabs.get)",
      async run(a, { api }) {
        const direction = oneOf(a, "direction", ["up", "down"] as const)
        return { moved: await deps.reorderTab(taskId(a), tabId(a), direction === "up" ? -1 : 1, api) }
      },
    },
    "file.openExternal": {
      kind: "write",
      destructive: false,
      wraps: "helper openExternally (the Mac's `open`) on a media/document file inside the task's worktree",
      run: (a, { api }) => runFileOpenExternal(deps, a, api),
    },
    "file.reveal": {
      kind: "write",
      destructive: false,
      wraps: "helper revealInFileManager (the Mac's `open -R`) on a file or folder inside the task's worktree",
      async run(a, { api }) {
        deps.reveal(await confinedPath(deps, a, api))
        return {}
      },
    },
    "file.openTerminal": {
      kind: "write",
      destructive: false,
      wraps:
        "rove api tab-new --kind shell --type `cd -- '<dir>'`: a shell tab in a folder of the task's worktree (a file's own folder); the line is built here, the client names only the path",
      run: (a, { api }) => runFileOpenTerminal(deps, a, api),
    },
    "fs.subdirs": {
      kind: "read",
      destructive: false,
      wraps: "helpers normalizePastedPath + splitPathForDirSuggest + listSubdirs + filterSubdirs + isGitDir",
      async run(a) {
        return runFsSubdirs(deps, a)
      },
    },
    "repo.probe": {
      kind: "read",
      destructive: false,
      wraps:
        "helpers validateRepoPath + listLocalBranches + getCurrentBranch (+ rpc worktree.discoverAdoptable); with `machine`, repo-match --path there",
      run: (a, { api }) => runRepoProbe(a, api),
    },
  }
}

export const TASKOPS_OPS: OpTable = taskOps()
