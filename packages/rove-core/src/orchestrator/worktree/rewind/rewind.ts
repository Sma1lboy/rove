import type { ExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { ConnectionLostError, fewAtOnce } from "@sma1lboy/rove-core/exec/few-at-once.ts"
import type {
  CheckpointRecord,
  RewindPlan,
  RewindRequest,
  RewindResult,
} from "@sma1lboy/rove-daemon/daemon/contracts/checkpoint-contracts.ts"
import { CheckpointError } from "../checkpoint-error.ts"
import {
  type CheckpointDeps,
  assertSafeWorkTree,
  fillIndex,
  headCommit,
  listCheckpoints,
  recordCheckpoint,
} from "../checkpoint.ts"
import { foldersBack } from "./folder-perms.ts"
import { GITLINK, type RewindGit, hashFiles, must, oneCase, read } from "./git-read.ts"
import { summary } from "./large-files.ts"
import { type Notes, type Snapshot, foldersOf, readNotes, statesAt, takeNotes } from "./notes.ts"
import { putBack, settleFolders } from "./put-back.ts"
import { baseOf, drawPlan, findTarget, treeChanges } from "./rewind-plan.ts"
import { type StagedThen, everyPath, restage } from "./staging.ts"
import { type TempIndexGit, feedIndex, linesFrom, withTempIndex } from "./temp-index.ts"
import {
  type Manifest,
  type Step,
  behind,
  changedAside,
  closeFolder,
  closeUp,
  fillFolder,
  forward,
  isDone,
  markDone,
  moveAll,
  openFolder,
  relock,
  wantPerms,
  writeManifest,
} from "./work-folder.ts"

export async function planRewind(
  deps: CheckpointDeps,
  host: ExecHost,
  cwd: string,
  taskId: string,
  req: RewindRequest,
): Promise<RewindPlan> {
  const exec = fewAtOnce(host)
  const g: RewindGit = { deps, exec, cwd }
  const aside = await settleFolders(g, await assertSafeWorkTree(deps, exec, cwd), req.to)
  const all = await listCheckpoints(deps, exec, cwd, taskId)
  const { target, after } = findTarget(all, taskId, req)
  const head = await headCommit(deps, exec, cwd)
  return withTempIndex(g, async (gitIdx, indexPath) => {
    const [now, notes] = await Promise.all([
      fillIndex(deps, exec, cwd, head, gitIdx, indexPath, { savedIn: after?.tree }),
      readNotes(g, target.notes),
    ])
    const plan = await drawPlan(g, all, taskId, req, { ...now, head }, notes)
    const dirty = await dirtyRepos(gitIdx)
    const repos = [...new Set([...(plan.repos ?? []), ...dirty])].sort()
    return { ...plan, ...(repos.length > 0 ? { repos } : {}), ...(aside.length > 0 ? { aside } : {}) }
  })
}

async function dirtyRepos(gitIdx: TempIndexGit): Promise<string[]> {
  const out = await gitIdx(["diff-files", "--raw", "-z", "--ignore-submodules=none"])
  must(out, "looking at nested repositories")
  const parts = out.stdout.split("\0")
  return parts.flatMap((row, i) => (row.startsWith(`:${GITLINK} `) ? [parts[i + 1] ?? ""] : []))
}

function alreadyBack(all: readonly CheckpointRecord[], now: string, req: RewindRequest): CheckpointRecord | undefined {
  const at = all.findLastIndex((c) => c.kind === "rewind")
  const last = all[at]
  if (last?.to !== req.to || last.who !== req.who || all.slice(at).some((c) => c.tree !== last.tree)) return undefined
  return last.tree === now ? all.find((c) => c.n === last.of && c.kind === "undo") : undefined
}

async function mixTree(g: RewindGit, now: string, target: string, paths: readonly string[]): Promise<string> {
  if (paths.length === 0) return now
  const mixed = await withTempIndex(g, async (gitIdx, indexPath) => {
    must(await gitIdx(["read-tree", now]), "choosing files")
    await feedIndex(g, indexPath, await linesFrom(g, target, paths))
    const written = await gitIdx(["write-tree"])
    must(written, "write-tree")
    return written.stdout.trim()
  })
  const wanted = new Set(paths)
  const stray = (await treeChanges(g, now, mixed)).find((change) => !wanted.has(change.path))
  if (stray)
    throw new CheckpointError(
      "CHECKPOINT_REFUSED",
      `${stray.path} is in the way of a file this would bring back; move it first`,
    )
  return mixed
}

async function stagedAt(
  g: RewindGit,
  record: CheckpointRecord,
  notes: Notes | undefined,
): Promise<StagedThen | undefined> {
  if (!notes?.staged) return undefined
  const base = await baseOf(g, record)
  const paths = base
    ? (await treeChanges(g, base, notes.staged)).map((change) => change.path)
    : await everyPath(g, notes.staged)
  return { tree: notes.staged, paths: new Set(paths) }
}

async function notesAfter(g: RewindGit, index: string, tree: string, now: Snapshot): Promise<string> {
  return withTempIndex(g, async (gitIdx) => {
    must(await gitIdx(["read-tree", tree]), "read-tree")
    const staged = await gitIdx(["write-tree"], { GIT_INDEX_FILE: index })
    must(staged, "write-tree")
    return (await takeNotes(g, gitIdx, { ...now, tree, staged: staged.stdout.trim() })).notes
  })
}

const UNCHANGED = "nothing was changed: "
const plainly = (err: unknown): string =>
  err instanceof Error ? err.message.replace(/^CHECKPOINT_\w+: /, "").replace(UNCHANGED, "") : String(err)
const refused = (paths: readonly string[]) =>
  new CheckpointError("CHECKPOINT_REFUSED", `${UNCHANGED}someone changed ${paths.join(", ")} just now`)

async function assertUntouched(g: RewindGit, steps: readonly Step[]): Promise<void> {
  const found = await hashFiles(
    g,
    steps.map((step) => step.path),
  )
  const blind = (await read(g, ["config", "--type=bool", "--default=false", "core.ignorecase"])).trim() === "true"
  const fold = (name: string) => (blind ? oneCase(name) : name)
  const held = new Set(steps.filter((step) => step.from).map((step) => fold(step.path)))
  const moved = steps.filter(({ path, from }, i) =>
    from
      ? found[i] !== from
      : found[i] !== "-" && found[i] !== "d" && !(blind && held.has(fold(path))) && !behind(held, fold(path)),
  )
  if (moved.length > 0) throw refused(moved.map((step) => step.path))
}

export async function rewind(
  deps: CheckpointDeps,
  host: ExecHost,
  cwd: string,
  taskId: string,
  req: RewindRequest,
): Promise<RewindResult> {
  const exec = fewAtOnce(host)
  const g: RewindGit = { deps, exec, cwd }
  const gitDir = await assertSafeWorkTree(deps, exec, cwd)
  const before = await settleFolders(g, gitDir, req.to)
  const all = await listCheckpoints(deps, exec, cwd, taskId)
  const { target, after } = findTarget(all, taskId, req)
  const answered = req.ask ? all.find((c) => c.kind === "rewind" && c.ask === req.ask) : undefined
  const first = answered && all.find((c) => c.n === answered.of && c.kind === "undo")
  if (first)
    return {
      target,
      undo: first,
      uncaptured: [],
      files: [],
      already: true,
      ...(before.length > 0 ? { aside: before } : {}),
    }
  const head = await headCommit(deps, exec, cwd)

  return await withTempIndex(g, async (gitIdx, indexPath) => {
    const now = await fillIndex(deps, exec, cwd, head, gitIdx, indexPath, {
      keepAs: `${indexPath}-was`,
      savedIn: after?.tree,
    })
    const targetNotes = await readNotes(g, target.notes)
    const plan = await drawPlan(g, all, taskId, req, { ...now, head }, targetNotes)
    const made = plan.files.some((file) => file.reverts) ? undefined : alreadyBack(all, now.tree, req)
    if (made) {
      const aside = before.length > 0 ? { aside: before } : {}
      return {
        target,
        undo: made,
        uncaptured: [...(plan.repos ?? []), ...now.skipped, ...now.large],
        files: [],
        already: true,
        ...aside,
      }
    }
    if (req.expect !== undefined && req.expect !== plan.token)
      throw new CheckpointError("PLAN_CHANGED", "files were edited since the preview; look at the new list first")
    const paths = plan.files.filter((file) => file.reverts).map((file) => file.path)
    const mixed = await mixTree(g, now.tree, target.tree, paths)
    const { notes, repos } = await takeNotes(g, gitIdx, now, new Set(paths))
    const nowNotes = await readNotes(g, notes)
    const [from, to, stagedThen] = await Promise.all([
      statesAt(g, now.tree, nowNotes, paths),
      statesAt(g, target.tree, targetNotes, paths),
      stagedAt(g, target, targetNotes),
    ])
    const steps: Step[] = paths.map((path) => ({ path, from: from.get(path)?.sha ?? "", to: "" }))
    await assertUntouched(g, steps)

    const since = after ?? target
    const trail = [since, ...all.filter((c) => c.n > since.n)]
    const chmods =
      nowNotes && targetNotes ? await foldersBack(g, { trail, now: nowNotes, target: targetNotes, req }, paths) : []
    const permNow = (dir: string) => nowNotes?.dirs.get(dir) ?? nowNotes?.usual[2] ?? "755"
    const manifest: Omit<Manifest, "files"> = {
      dirs: foldersOf(nowNotes, from.keys()),
      chmods: chmods.map(([dir]) => [dir, permNow(dir)]),
      made: { task: taskId, after: all.at(-1)?.n ?? 0, tree: mixed },
    }
    const dir = await openFolder(g, gitDir)
    const mark = { head, large: summary(now.large), ...(req.who ? { who: req.who } : {}) }
    let undo: CheckpointRecord | undefined
    const went = async (made: CheckpointRecord): Promise<RewindResult> => {
      const aside = [...before, ...(await closeUp(g, dir, steps).catch(() => []))]
      const uncaptured = [...repos, ...now.skipped, ...now.large]
      return { target, undo: made, uncaptured, files: plan.files, ...(aside.length > 0 ? { aside } : {}) }
    }
    try {
      const shas = await fillFolder(
        g,
        dir,
        paths.map((path) => {
          const state = to.get(path)
          const perm = state?.perm ?? from.get(path)?.perm
          return { path, ...(state ? { state: { ...state, ...(perm ? { perm } : {}) } } : {}) }
        }),
      )
      shas.forEach((sha, i) => {
        const step = steps[i] as Step
        const perm = sha && sha === step.from ? to.get(step.path)?.perm : undefined
        steps[i] = { ...step, to: sha, ...(perm ? { perm } : {}) }
      })
      await writeManifest(g, dir, { files: steps, ...manifest })
      undo = await recordCheckpoint(deps, exec, cwd, taskId, {
        ...mark,
        kind: "undo",
        tree: now.tree,
        notes,
        wrote: mixed,
        last: all.at(-1)?.n,
        ...(req.running ? { by: req.running } : {}),
      })
      const wrote = await moveAll(g, dir, forward(steps), foldersOf(targetNotes, to.keys()), false)
      if (wrote.blocked.length > 0) throw refused(wrote.blocked)
      const edited = await changedAside(g, dir, steps)
      if (edited.length > 0) throw refused(edited)
      const { index } = await restage(g, dir, `${indexPath}-was`, head, stagedThen, paths)
      if (chmods.length > 0) await wantPerms(g, dir, chmods)
      await relock(g, dir)
      await recordCheckpoint(deps, exec, cwd, taskId, {
        ...mark,
        kind: "rewind",
        tree: mixed,
        notes: await notesAfter(g, index, mixed, now),
        last: undo.n,
        of: undo.n,
        to: target.n,
        ...(req.ask ? { ask: req.ask } : {}),
        by: req.who ? [req.who] : [],
      })
      await markDone(g, dir)
      return await went(undo)
    } catch (err) {
      if (undo && (await isDone(g, dir).catch(() => false))) return went(undo)
      const why = plainly(err)
      let lost = err instanceof ConnectionLostError
      const point = undo ? `; checkpoint ${undo.n} holds them as they were` : ""
      const back = await putBack(g, dir, { files: steps, ...manifest }).catch((again: unknown) => {
        lost ||= again instanceof ConnectionLostError
        return plainly(again)
      })
      const failed = lost ? "CHECKPOINT_UNREACHABLE" : "CHECKPOINT_FAILED"
      if (typeof back === "string")
        throw new CheckpointError(
          failed,
          `${why}; some files could not be put back yet (${back}). Ask again once that folder can be reached: Rove then says it went back, or puts everything back and starts over${point}`,
        )
      const { left, kept } = back
      const aside = kept.length > 0 ? `; a copy is kept in ${kept.join(", ")}` : ""
      if (left.length > 0)
        throw new CheckpointError(
          failed,
          `${why}; some files could not be put back because someone changed them meanwhile: ${left.join(", ")}${point}${aside}`,
        )
      if (err instanceof CheckpointError && err.code === "CHECKPOINT_REFUSED")
        throw new CheckpointError("CHECKPOINT_REFUSED", `${UNCHANGED}${why}${aside}`)
      throw new CheckpointError(failed, `${why}; every file was put back${aside}`)
    } finally {
      closeFolder(dir)
    }
  })
}
