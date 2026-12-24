import path from "node:path"
import type { ExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { ConnectionLostError, fewAtOnce, unlessLost } from "@sma1lboy/rove-core/exec/few-at-once.ts"
import {
  type CheckpointKind,
  type CheckpointRecord,
  END_SLACK_MS,
  type LargeFiles,
  type TakeCheckpointOpts,
  type TakeCheckpointResult,
} from "@sma1lboy/rove-daemon/daemon/contracts/checkpoint-contracts.ts"
import { addAll, addExcept } from "./add-all.ts"
import { CheckpointError } from "./checkpoint-error.ts"
import type { GitRunOpts, GitRunResult } from "./git.ts"
import { canonicalize } from "./paths.ts"
import { GITLINK, type RewindGit, must, read, readOr, treeEntries } from "./rewind/git-read.ts"
import { findLarge, largeMark, readLargeMark, summary } from "./rewind/large-files.ts"
import { type Snapshot, takeNotes } from "./rewind/notes.ts"
import { settleFolders } from "./rewind/put-back.ts"
import { type TempIndexGit, listBeside, removeStaleTempIndexes, withTempIndex } from "./rewind/temp-index.ts"

export interface CheckpointDeps {
  runGit(exec: ExecHost, args: readonly string[], opts: GitRunOpts): Promise<GitRunResult>
}

export const CHECKPOINT_RETENTION = 400

const REF_ROOT = "refs/rove/checkpoints"
const BUSY_MARKERS: Readonly<Record<string, string>> = {
  "rebase-merge": "a rebase",
  "rebase-apply": "a rebase or `git am`",
  MERGE_HEAD: "a merge",
  CHERRY_PICK_HEAD: "a cherry-pick",
  REVERT_HEAD: "a revert",
  BISECT_LOG: "a bisect",
}

const ADD_LISTED = 'git update-index --add --remove -z --stdin < "$1"'

export function checkpointRef(taskId: string, n: number): string {
  return `${REF_ROOT}/${taskId}/${n}`
}

const FALLBACK_IDENTITY = {
  GIT_AUTHOR_NAME: "Rove",
  GIT_AUTHOR_EMAIL: "rove@localhost",
  GIT_COMMITTER_NAME: "Rove",
  GIT_COMMITTER_EMAIL: "rove@localhost",
}

function parseSubject(subject: string): Omit<CheckpointRecord, "n" | "ref" | "commit" | "tree" | "head"> {
  const parts = subject.trim().split(/\s+/).slice(3)
  const at = parts.pop() ?? ""
  const tabId = parts.find((part) => !part.includes("="))
  const marks = new Map(
    parts.filter((part) => part.includes("=")).map((part) => part.split(/=(.*)/s, 2) as [string, string]),
  )
  const kind = marks.get("kind") as CheckpointKind | undefined
  const who = marks.get("who")
  const by = marks.get("by")
  const notes = marks.get("notes")
  const [of, to] = [marks.get("of"), marks.get("to")]
  const [wrote, ask] = [marks.get("wrote"), marks.get("ask")]
  const large = readLargeMark(marks.get("large") ?? "")
  return {
    at,
    ...(tabId ? { tabId } : {}),
    ...(who ? { who } : {}),
    ...(kind ? { kind } : {}),
    ...(by !== undefined ? { by: by.split(",").filter(Boolean) } : {}),
    ...(notes ? { notes } : {}),
    ...(of ? { of: Number(of) } : {}),
    ...(to ? { to: Number(to) } : {}),
    ...(wrote ? { wrote } : {}),
    ...(ask ? { ask } : {}),
    ...(large ? { large } : {}),
  }
}

export async function listCheckpoints(
  deps: CheckpointDeps,
  host: ExecHost,
  cwd: string,
  taskId: string,
): Promise<CheckpointRecord[]> {
  const prefix = `${REF_ROOT}/${taskId}/`
  const out = await deps.runGit(
    fewAtOnce(host),
    ["for-each-ref", "--format=%(refname)%09%(objectname)%09%(tree)%09%(parent)%09%(subject)", prefix],
    {
      cwd,
      allowFail: true,
      readOnly: true,
    },
  )
  if (out.exitCode !== 0) return []
  const records: CheckpointRecord[] = []
  for (const line of out.stdout.split("\n")) {
    const [ref, commit, tree, parents = "", subject = ""] = line.split("\t")
    const n = Number(ref?.slice(prefix.length))
    if (!ref || !commit || !tree || !Number.isInteger(n)) continue
    const marks = parseSubject(subject)
    const head = parents.split(" ").find((parent) => parent && parent !== marks.notes)
    records.push({ n, ref, commit, tree, ...(head ? { head } : {}), ...marks })
  }
  return records.sort((a, b) => a.n - b.n)
}

export async function gitlinkPaths(exec: ExecHost, deps: CheckpointDeps, cwd: string, tree: string): Promise<string[]> {
  const entries = await treeEntries({ deps, exec, cwd }, tree).catch(unlessLost([]))
  return entries.filter((entry) => entry.mode === GITLINK).map((entry) => entry.path)
}

async function isSameDir(exec: ExecHost, dir: string, toplevel: string): Promise<boolean> {
  if (!exec.isRemote) return canonicalize(dir) === canonicalize(toplevel)
  const norm = (p: string) => path.posix.resolve("/", p)
  if (norm(dir) === norm(toplevel)) return true
  const physical = await exec.run(["pwd", "-P"], { cwd: dir })
  return physical.exitCode === 0 && norm(physical.stdout.trim()) === norm(toplevel)
}

export async function assertSafeWorkTree(deps: CheckpointDeps, exec: ExecHost, cwd: string): Promise<string> {
  const out = await deps.runGit(exec, ["rev-parse", "--show-toplevel", "--git-dir"], {
    cwd,
    allowFail: true,
    readOnly: true,
  })
  const [toplevel, rawGitDir] = out.stdout.split("\n")
  if (out.exitCode !== 0 || !toplevel || !rawGitDir)
    throw new CheckpointError("CHECKPOINT_FAILED", `${cwd} is not a git work tree`)
  if (!(await isSameDir(exec, cwd, toplevel)))
    throw new CheckpointError("CHECKPOINT_REFUSED", `${cwd} is not the root of its git work tree (${toplevel})`)
  const gitDir = path.resolve(cwd, rawGitDir)
  const busy = (await exec.readdir(gitDir)).find((name) => Object.hasOwn(BUSY_MARKERS, name))
  if (busy)
    throw new CheckpointError(
      "CHECKPOINT_REFUSED",
      `${BUSY_MARKERS[busy]} is in progress in ${cwd} (${busy}); finish or abort it first`,
    )
  const unmerged = await deps.runGit(exec, ["ls-files", "--unmerged"], { cwd, allowFail: true, readOnly: true })
  if (unmerged.exitCode !== 0) throw new CheckpointError("CHECKPOINT_FAILED", "git ls-files --unmerged failed")
  if (unmerged.stdout.trim())
    throw new CheckpointError("CHECKPOINT_REFUSED", `${cwd} has unresolved merge conflicts in its index`)
  return gitDir
}

async function writeTree(gitIdx: TempIndexGit): Promise<string> {
  const tree = (await gitIdx(["write-tree"])).stdout.trim()
  if (!tree) throw new CheckpointError("CHECKPOINT_FAILED", "write-tree failed")
  return tree
}

export async function fillIndex(
  deps: CheckpointDeps,
  exec: ExecHost,
  cwd: string,
  head: string,
  tempGit: TempIndexGit,
  indexPath: string,
  opts: { readonly keepAs?: string; readonly savedIn?: string; readonly env?: Record<string, string> } = {},
): Promise<Snapshot> {
  const { keepAs, savedIn, env } = opts
  const g = { deps, exec, cwd }
  const gitIdx: TempIndexGit = (args, more) => tempGit(args, { ...env, ...more })
  const real = (await read(g, ["rev-parse", "--git-path", "index"])).trim()
  const copy = await exec.run(["cp", "-p", real, indexPath], { cwd })
  const copied = copy.exitCode === 0
  if (copy.exitCode > 0 && (await exec.exists(path.resolve(cwd, real)))) must(copy, "copying the staging area")
  if (!copied && head && (await gitIdx(["read-tree", head])).exitCode !== 0)
    throw new CheckpointError("CHECKPOINT_FAILED", "read-tree failed")
  if (copied && keepAs) must(await exec.run(["cp", "-p", indexPath, keepAs], { cwd }), "copying the staging area")
  const staged = await writeTree(gitIdx)
  const found = await findLarge(g, indexPath, savedIn)
  const addListed = async (names: readonly string[]) =>
    exec.run(["sh", "-c", ADD_LISTED, "sh", await listBeside(g, indexPath, names)], {
      cwd,
      env: { ...env, GIT_INDEX_FILE: indexPath },
    })
  const { out, skipped } = await (found.large.length === 0 ? addAll(gitIdx) : addExcept(gitIdx, addListed, found))
  if (out.exitCode !== 0) throw new CheckpointError("CHECKPOINT_FAILED", `git add -A failed: ${out.stderr.trim()}`)
  return { tree: await writeTree(gitIdx), staged, skipped, large: found.large }
}

export async function headCommit(deps: CheckpointDeps, exec: ExecHost, cwd: string): Promise<string> {
  const out = await deps.runGit(exec, ["rev-parse", "--verify", "-q", "HEAD"], { cwd, allowFail: true, readOnly: true })
  if (out.exitCode === 1) return ""
  must(out, "looking for the last commit")
  return out.stdout.trim()
}

const notesOf = async (g: RewindGit, { notes }: CheckpointRecord): Promise<string> =>
  notes ? (await readOr(g, ["rev-parse", "--verify", "-q", `${notes}^{tree}`])).trim() : ""

const sameEnd = ({ kind, who, at }: CheckpointRecord, opts: TakeCheckpointOpts): boolean =>
  (!kind || kind === "end") &&
  who === opts.who &&
  Math.abs((opts.now ?? new Date()).getTime() - Date.parse(at)) <= END_SLACK_MS

const unlessMoving = (err: unknown): string[] => {
  if (err instanceof ConnectionLostError) throw err
  if (err instanceof CheckpointError && err.code === "CHECKPOINT_REFUSED") throw err
  return []
}

export async function settleRewinds(deps: CheckpointDeps, host: ExecHost, cwd: string): Promise<string[]> {
  const exec = fewAtOnce(host)
  return settleFolders({ deps, exec, cwd }, await assertSafeWorkTree(deps, exec, cwd))
}

export async function takeCheckpoint(
  deps: CheckpointDeps,
  host: ExecHost,
  worktreePath: string,
  taskId: string,
  opts: TakeCheckpointOpts = {},
): Promise<TakeCheckpointResult> {
  const exec = fewAtOnce(host)
  const g = { deps, exec, cwd: worktreePath }
  const gitDir = await assertSafeWorkTree(deps, exec, worktreePath)
  await Promise.all([removeStaleTempIndexes(exec, gitDir), settleFolders(g, gitDir).catch(unlessMoving)])
  const head = await headCommit(deps, exec, worktreePath)
  return withTempIndex(g, async (gitIdx, indexPath) => {
    const now = await fillIndex(deps, exec, worktreePath, head, gitIdx, indexPath)
    const latest = (await listCheckpoints(deps, exec, worktreePath, taskId)).at(-1)
    const { notes, repos } = await takeNotes(g, gitIdx, now)
    const sameFiles = latest?.tree === now.tree
    const known = !opts.kind || (opts.kind === "end" && latest !== undefined && sameEnd(latest, opts))
    if (known && latest && sameFiles && (latest.head ?? "") === head && (await notesOf(g, latest)) === notes)
      return { created: false, checkpoint: latest }
    const checkpoint = await recordCheckpoint(deps, exec, worktreePath, taskId, {
      ...opts,
      kind: opts.kind && opts.kind !== "end" ? opts.kind : sameFiles ? "end" : undefined,
      tree: now.tree,
      notes,
      head,
      large: summary(now.large),
      last: latest?.n,
    })
    return { created: true, checkpoint, uncaptured: [...repos, ...now.skipped, ...now.large] }
  })
}

export async function recordCheckpoint(
  deps: CheckpointDeps,
  exec: ExecHost,
  cwd: string,
  taskId: string,
  opts: TakeCheckpointOpts & {
    readonly tree: string
    readonly head: string
    readonly last: number | undefined
    readonly notes: string
    readonly of?: number
    readonly to?: number
    readonly wrote?: string
    readonly ask?: string
    readonly large?: LargeFiles
  },
): Promise<CheckpointRecord> {
  const { tree, head } = opts
  const at = (opts.now ?? new Date()).toISOString()
  const hasIdentity =
    (await deps.runGit(exec, ["var", "GIT_COMMITTER_IDENT"], { cwd, allowFail: true, readOnly: true })).exitCode === 0
  const commitTree = async (of: string, parents: readonly string[], message: string): Promise<string> => {
    const args = ["commit-tree", of, ...parents.flatMap((parent) => ["-p", parent]), "-m", message]
    const commit = await deps.runGit(exec, args, {
      cwd,
      allowFail: true,
      ...(hasIdentity ? {} : { env: FALLBACK_IDENTITY }),
    })
    if (commit.exitCode !== 0 || !commit.stdout.trim())
      throw new CheckpointError("CHECKPOINT_FAILED", `commit-tree failed: ${commit.stderr.trim()}`)
    return commit.stdout.trim()
  }
  const headParent = head ? [head] : []
  const notes = await commitTree(opts.notes, [], "rove snapshot notes")
  const marks = [
    opts.tabId,
    opts.who && `who=${opts.who}`,
    opts.kind && `kind=${opts.kind}`,
    opts.by && `by=${opts.by.join(",")}`,
    `notes=${notes}`,
    opts.of && `of=${opts.of}`,
    opts.to && `to=${opts.to}`,
    opts.wrote && `wrote=${opts.wrote}`,
    opts.ask && `ask=${opts.ask}`,
    opts.large && largeMark(opts.large),
    at,
  ].filter(Boolean)
  for (let n = (opts.last ?? 0) + 1, attempt = 0; attempt < 5; n++, attempt++) {
    const subject = ["rove checkpoint", n, ...marks].join(" ")
    const commit = await commitTree(tree, [...headParent, notes], subject)
    const ref = checkpointRef(taskId, n)
    if ((await deps.runGit(exec, ["update-ref", ref, commit, ""], { cwd, allowFail: true })).exitCode === 0) {
      await pruneCheckpoints(deps, exec, cwd, taskId).catch(() => undefined)
      return { n, ref, commit, tree, ...(head ? { head } : {}), ...parseSubject(subject) }
    }
  }
  throw new CheckpointError("CHECKPOINT_FAILED", `could not allocate a checkpoint number for ${taskId}`)
}

async function deleteRefs(deps: CheckpointDeps, exec: ExecHost, cwd: string, refs: readonly string[]): Promise<void> {
  for (const ref of refs) await deps.runGit(exec, ["update-ref", "-d", ref], { cwd, allowFail: true })
}

export async function pruneCheckpoints(
  deps: CheckpointDeps,
  exec: ExecHost,
  cwd: string,
  taskId: string,
  keep: number = CHECKPOINT_RETENTION,
): Promise<number> {
  const all = (await listCheckpoints(deps, exec, cwd, taskId)).filter((c) => c.kind !== "undo" && c.kind !== "rewind")
  const doomed = all.slice(0, Math.max(0, all.length - keep))
  await deleteRefs(
    deps,
    exec,
    cwd,
    doomed.map((c) => c.ref),
  )
  return doomed.length
}

export async function deleteTaskCheckpoints(
  deps: CheckpointDeps,
  exec: ExecHost,
  cwd: string,
  taskId: string,
): Promise<number> {
  const all = await listCheckpoints(deps, exec, cwd, taskId)
  await deleteRefs(
    deps,
    exec,
    cwd,
    all.map((c) => c.ref),
  )
  return all.length
}

export async function moveTaskCheckpoints(
  deps: CheckpointDeps,
  exec: ExecHost,
  cwd: string,
  fromId: string,
  toId: string,
): Promise<number> {
  let moved = 0
  for (const c of await listCheckpoints(deps, exec, cwd, fromId)) {
    const created = await deps.runGit(exec, ["update-ref", checkpointRef(toId, c.n), c.commit, ""], {
      cwd,
      allowFail: true,
    })
    if (created.exitCode !== 0) continue
    await deleteRefs(deps, exec, cwd, [c.ref])
    moved++
  }
  return moved
}
