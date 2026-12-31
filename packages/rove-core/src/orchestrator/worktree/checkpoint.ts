import path from "node:path"
import type { ExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { ConnectionLostError, fewAtOnce, unlessLost } from "@sma1lboy/rove-core/exec/few-at-once.ts"
import { inOrder, joined, outputOf } from "@sma1lboy/rove-core/exec/one-trip.ts"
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
import { GITLINK, type RewindGit, must, readOr, shell, treeEntries } from "./rewind/git-read.ts"
import { findLarge, largeMark, readLargeMark, sizeSteps, summary } from "./rewind/large-files.ts"
import { type Snapshot, takeNotes } from "./rewind/notes.ts"
import { type Looked, leftIn, settleFolders } from "./rewind/put-back.ts"
import {
  type TempIndexGit,
  gitPath,
  listBeside,
  onIndex,
  removeStaleTempIndexes,
  tidied,
  withTempIndex,
} from "./rewind/temp-index.ts"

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

export const NO_IDENTITY = 128
export const FALLBACK_IDENTITY = {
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
  return checkpointsIn(await askCheckpoints(deps, fewAtOnce(host), cwd, taskId), taskId)
}

const askCheckpoints = (deps: CheckpointDeps, exec: ExecHost, cwd: string, taskId: string): Promise<GitRunResult> => {
  const format = "--format=%(refname)%09%(objectname)%09%(tree)%09%(parent)%09%(subject)"
  const args = ["for-each-ref", format, `${REF_ROOT}/${taskId}/`]
  return deps.runGit(exec, args, { cwd, allowFail: true, readOnly: true })
}

function checkpointsIn(out: GitRunResult, taskId: string): CheckpointRecord[] {
  const prefix = `${REF_ROOT}/${taskId}/`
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

const NAMES = `d=$(git rev-parse --git-dir) && ls -1A -- "$d" && echo / && ls -1A`

async function namesAt(g: RewindGit): Promise<readonly [string[], string[]]> {
  const [inGit = "", inTree = ""] = (await shell(g, "looking for unfinished work", NAMES)).split("\n/\n")
  return [inGit.split("\n"), inTree.split("\n")]
}

export async function assertSafeWorkTree(deps: CheckpointDeps, exec: ExecHost, cwd: string): Promise<Looked> {
  const opts = { cwd, allowFail: true, readOnly: true }
  const [out, unmerged, there] = await Promise.all([
    deps.runGit(exec, ["rev-parse", "--show-toplevel", "--git-dir"], opts),
    deps.runGit(exec, ["ls-files", "--unmerged"], opts),
    exec.isRemote ? namesAt({ deps, exec, cwd }).catch((err: unknown) => ({ err })) : undefined,
  ])
  const [toplevel, rawGitDir] = out.stdout.split("\n")
  if (out.exitCode !== 0 || !toplevel || !rawGitDir)
    throw new CheckpointError("CHECKPOINT_FAILED", `${cwd} is not a git work tree`)
  if (!(await isSameDir(exec, cwd, toplevel)))
    throw new CheckpointError("CHECKPOINT_REFUSED", `${cwd} is not the root of its git work tree (${toplevel})`)
  const gitDir = path.resolve(cwd, rawGitDir)
  if (there && "err" in there) throw there.err
  const [inGit, inTree] = there ?? (await Promise.all([exec.readdir(gitDir), exec.readdir(cwd)]))
  const busy = inGit.find((name) => Object.hasOwn(BUSY_MARKERS, name))
  if (busy)
    throw new CheckpointError(
      "CHECKPOINT_REFUSED",
      `${BUSY_MARKERS[busy]} is in progress in ${cwd} (${busy}); finish or abort it first`,
    )
  if (unmerged.exitCode !== 0) throw new CheckpointError("CHECKPOINT_FAILED", "git ls-files --unmerged failed")
  if (unmerged.stdout.trim())
    throw new CheckpointError("CHECKPOINT_REFUSED", `${cwd} has unresolved merge conflicts in its index`)
  return { gitDir, inGit, inTree }
}

function treeIn(written: GitRunResult): string {
  const tree = written.stdout.trim()
  if (!tree) throw new CheckpointError("CHECKPOINT_FAILED", "write-tree failed")
  return tree
}

export async function fillIndex(
  g: RewindGit,
  head: string,
  tempGit: TempIndexGit,
  indexPath: string,
  opts: { readonly keepAs?: string; readonly savedIn?: string; readonly env?: Record<string, string> } = {},
): Promise<Snapshot> {
  const { keepAs, savedIn, env } = opts
  const { exec, cwd } = g
  const gitIdx: TempIndexGit = (args, more) => tempGit(args, { ...env, ...more })
  const real = await gitPath(g, "index")
  const copy = (from: string, to: string) => ({ run: (on: ExecHost) => on.run(["cp", "-p", from, to], { cwd }) })
  const write = onIndex(g, indexPath, ["write-tree"], { env })
  const keep = keepAs ? [copy(indexPath, keepAs)] : []
  const first = await inOrder(exec, [copy(real, indexPath), ...keep, write, ...sizeSteps(g, indexPath)])
  const copied = first[0]?.exitCode === 0
  if (first[0] && first[0].exitCode > 0 && (await exec.exists(path.resolve(cwd, real))))
    must(first[0], "copying the staging area")
  if (copied && keepAs && first[1]) must(first[1], "copying the staging area")
  if (!copied && head && (await gitIdx(["read-tree", head])).exitCode !== 0)
    throw new CheckpointError("CHECKPOINT_FAILED", "read-tree failed")
  const [before, ...seen] = copied ? first.slice(-3) : []
  const staged = treeIn(before ?? (await gitIdx(["write-tree"])))
  const found = await findLarge(g, indexPath, savedIn, seen)
  if (found.large.length === 0) {
    const add = onIndex(g, indexPath, ["add", "-A"], { env: { ...env, LC_ALL: "C" } })
    const [added, after] = await inOrder(exec, [add, write])
    if (added?.exitCode === 0 && after) return { tree: treeIn(after), staged, skipped: [], large: [] }
  }
  const addListed = async (names: readonly string[]) =>
    exec.run(["sh", "-c", ADD_LISTED, "sh", await listBeside(g, indexPath, names)], {
      cwd,
      env: { ...env, GIT_INDEX_FILE: indexPath },
    })
  const { out, skipped } = await (found.large.length === 0 ? addAll(gitIdx) : addExcept(gitIdx, addListed, found))
  if (out.exitCode !== 0) throw new CheckpointError("CHECKPOINT_FAILED", `git add -A failed: ${out.stderr.trim()}`)
  return { tree: treeIn(await gitIdx(["write-tree"])), staged, skipped, large: found.large }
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
  const exec = joined(host)
  const looked = await assertSafeWorkTree(deps, exec, cwd)
  const g = { deps, exec, cwd, gitDir: looked.gitDir }
  return settleFolders(g, leftIn(g, looked))
}

export async function takeCheckpoint(
  deps: CheckpointDeps,
  host: ExecHost,
  worktreePath: string,
  taskId: string,
  opts: TakeCheckpointOpts = {},
): Promise<TakeCheckpointResult> {
  const exec = joined(host)
  const [looked, head] = await Promise.all([
    assertSafeWorkTree(deps, exec, worktreePath),
    headCommit(deps, exec, worktreePath),
  ])
  const { gitDir } = looked
  const g = { deps, exec, cwd: worktreePath, gitDir, tidying: [] as Promise<unknown>[] }
  await settleFolders(g, leftIn(g, looked)).catch(unlessMoving)
  g.tidying.push(removeStaleTempIndexes(exec, gitDir))
  const taking = withTempIndex<TakeCheckpointResult>(g, async (gitIdx, indexPath, drop) => {
    const [now, all] = await Promise.all([
      fillIndex(g, head, gitIdx, indexPath),
      listCheckpoints(deps, exec, worktreePath, taskId),
    ])
    const latest = all.at(-1)
    const [{ notes, repos }, latestNotes] = await Promise.all([takeNotes(g, gitIdx, now), latest && notesOf(g, latest)])
    const sameFiles = latest?.tree === now.tree
    const known = !opts.kind || (opts.kind === "end" && latest !== undefined && sameEnd(latest, opts))
    if (known && latest && sameFiles && (latest.head ?? "") === head && latestNotes === notes)
      return { created: false, checkpoint: latest }
    drop()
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
  return tidied(g, () => taking)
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
  const git = (args: readonly string[], env?: Record<string, string>) => ({
    run: (on: ExecHost) => deps.runGit(on, args, { cwd, allowFail: true, ...(env ? { env } : {}) }),
  })
  const headParent = head ? ["-p", head] : []
  const marks = (notes: string) =>
    [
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
  let identity: Record<string, string> | undefined
  for (let n = (opts.last ?? 0) + 1, attempt = 0; attempt < 5; attempt++) {
    const subject = (notes: string) => ["rove checkpoint", n, ...marks(notes)].join(" ")
    const ref = checkpointRef(taskId, n)
    const [known, noted, committed, saved, listed] = await inOrder(exec, [
      { ...git(["var", "GIT_COMMITTER_IDENT"], identity), soft: true },
      git(["commit-tree", opts.notes, "-m", "rove snapshot notes"], identity),
      git(["commit-tree", tree, ...headParent, "-p", outputOf(1), "-m", subject(outputOf(1))], identity),
      git(["update-ref", ref, outputOf(2), ""]),
      { run: (on) => askCheckpoints(deps, on, cwd, taskId), soft: true },
    ])
    const failed = [noted, committed].find((out) => out?.exitCode !== 0)
    if (failed || !noted || !committed) {
      if (identity || known?.exitCode !== NO_IDENTITY)
        throw new CheckpointError("CHECKPOINT_FAILED", `commit-tree failed: ${failed?.stderr.trim()}`)
      identity = FALLBACK_IDENTITY
      continue
    }
    if (saved?.exitCode === 0) {
      if (listed) await prune(deps, exec, cwd, checkpointsIn(listed, taskId)).catch(() => undefined)
      const commit = committed.stdout.trim()
      return { n, ref, commit, tree, ...(head ? { head } : {}), ...parseSubject(subject(noted.stdout.trim())) }
    }
    n++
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
  return prune(deps, exec, cwd, await listCheckpoints(deps, exec, cwd, taskId), keep)
}

async function prune(
  deps: CheckpointDeps,
  exec: ExecHost,
  cwd: string,
  listed: readonly CheckpointRecord[],
  keep: number = CHECKPOINT_RETENTION,
): Promise<number> {
  const all = listed.filter((c) => c.kind !== "undo" && c.kind !== "rewind")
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
  host: ExecHost,
  cwd: string,
  fromId: string,
  toId: string,
): Promise<number | null> {
  const exec = fewAtOnce(host)
  let left: number | null = null
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const all = await listCheckpoints(deps, exec, cwd, fromId)
      left = all.length
      for (const { n, ref, commit } of all) {
        const to = checkpointRef(toId, n)
        const made = await deps.runGit(exec, ["update-ref", to, commit, ""], { cwd, allowFail: true })
        if (made.exitCode !== 0) {
          const has = await deps.runGit(exec, ["rev-parse", "--verify", "-q", to], { cwd, allowFail: true })
          if (has.stdout.trim() !== commit) continue
        }
        await deleteRefs(deps, exec, cwd, [ref])
        left--
      }
      return left
    } catch (err) {
      if (!(err instanceof ConnectionLostError)) throw err
    }
  }
  return left
}
