import type { ExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { ConnectionLostError } from "@sma1lboy/rove-core/exec/few-at-once.ts"
import { joined, outputOf } from "@sma1lboy/rove-core/exec/one-trip.ts"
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
import { GITLINK, type RewindGit, hashFiles, must, oneCase, read, trip } from "./git-read.ts"
import { summary } from "./large-files.ts"
import { type Notes, type Snapshot, foldersOf, readNotes, statesAt, takeNotes } from "./notes.ts"
import { leftIn, putBack, settleFolders } from "./put-back.ts"
import { changesIn, diffArgs, drawPlan, findTarget, treeChanges } from "./rewind-plan.ts"
import { type StagedThen, everyPath, restage } from "./staging.ts"
import { type TempIndexGit, feedSteps, linesFrom, onIndex, tidied, withTempIndex } from "./temp-index.ts"
import {
  type Manifest,
  type Step,
  behind,
  changedAside,
  clearFolder,
  closeFolder,
  fillFolder,
  forward,
  gitPlaces,
  isDone,
  markDone,
  moveAll,
  openFolder,
  relock,
  wantPerms,
  writeManifest,
} from "./work-folder.ts"

async function start(
  deps: CheckpointDeps,
  host: ExecHost,
  cwd: string,
  taskId: string,
  asked: number,
): Promise<{ g: RewindGit & { gitDir: string }; head: string; aside: string[]; all: CheckpointRecord[] }> {
  const exec = joined(host)
  const [looked, head, listed] = await Promise.all([
    assertSafeWorkTree(deps, exec, cwd),
    headCommit(deps, exec, cwd),
    listCheckpoints(deps, exec, cwd, taskId),
  ])
  const g = { deps, exec, cwd, gitDir: looked.gitDir, tidying: [] }
  const left = leftIn(g, looked)
  if (left.length === 0) return { g, head, aside: [], all: listed }
  const aside = await settleFolders(g, left, asked)
  return { g, head, aside, all: await listCheckpoints(deps, exec, cwd, taskId) }
}

export async function planRewind(
  deps: CheckpointDeps,
  host: ExecHost,
  cwd: string,
  taskId: string,
  req: RewindRequest,
): Promise<RewindPlan> {
  const { g, head, aside, all } = await start(deps, host, cwd, taskId, req.to)
  const { target, after } = findTarget(all, taskId, req)
  const planning = withTempIndex(g, async (gitIdx, indexPath, drop) => {
    const [now, notes] = await Promise.all([
      fillIndex(g, head, gitIdx, indexPath, { savedIn: after?.tree }),
      readNotes(g, target.notes),
    ])
    const [plan, dirty] = await Promise.all([
      drawPlan(g, all, taskId, req, { ...now, head }, notes),
      dirtyRepos(gitIdx),
    ])
    drop()
    const repos = [...new Set([...(plan.repos ?? []), ...dirty])].sort()
    return { ...plan, ...(repos.length > 0 ? { repos } : {}), ...(aside.length > 0 ? { aside } : {}) }
  })
  return tidied(g, () => planning)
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
  const lines = await linesFrom(g, target, paths)
  const [written, changed] = await withTempIndex(g, async (_git, indexPath) => {
    const steps = [
      { ...onIndex(g, indexPath, ["read-tree", now]), what: "choosing files" },
      ...feedSteps(g, indexPath, lines),
      onIndex(g, indexPath, ["write-tree"]),
    ]
    const compare = onIndex(g, indexPath, diffArgs(now, outputOf(steps.length - 1)), { readOnly: true })
    return (await trip(g, [...steps, compare])).slice(-2)
  })
  const mixed = written?.stdout.trim() ?? ""
  const wanted = new Set(paths)
  const stray = changesIn(changed?.stdout ?? "").find((change) => !wanted.has(change.path))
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
  const { head: base } = record
  const paths = base
    ? (await treeChanges(g, base, notes.staged)).map((change) => change.path)
    : await everyPath(g, notes.staged)
  return { tree: notes.staged, paths: new Set(paths) }
}

async function notesAfter(g: RewindGit, index: string, tree: string, now: Snapshot): Promise<string> {
  return withTempIndex(g, async (gitIdx) => {
    const [filled, staged] = await Promise.all([
      gitIdx(["read-tree", tree]),
      gitIdx(["write-tree"], { GIT_INDEX_FILE: index }),
    ])
    must(filled, "read-tree")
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
  const paths = steps.map((step) => step.path)
  const [found, ignoresCase] = await Promise.all([
    hashFiles(g, paths),
    read(g, ["config", "--type=bool", "--default=false", "core.ignorecase"]),
  ])
  const blind = ignoresCase.trim() === "true"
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
  const { g, head, aside: before, all } = await start(deps, host, cwd, taskId, req.to)
  const { exec, gitDir } = g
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

  const going = withTempIndex(g, async (gitIdx, indexPath, drop) => {
    const [now, targetNotes] = await Promise.all([
      fillIndex(g, head, gitIdx, indexPath, { keepAs: `${indexPath}-was`, savedIn: after?.tree }),
      readNotes(g, target.notes),
    ])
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
    const [mixed, { notes, repos }] = await Promise.all([
      mixTree(g, now.tree, target.tree, paths),
      takeNotes(g, gitIdx, now, new Set(paths)),
    ])
    const reading = readNotes(g, notes)
    const [nowNotes, from, to, stagedThen] = await Promise.all([
      reading,
      statesAt(g, now.tree, reading, paths),
      statesAt(g, target.tree, targetNotes, paths),
      stagedAt(g, target, targetNotes),
    ])
    const steps: Step[] = paths.map((path) => ({ path, from: from.get(path)?.sha ?? "", to: "" }))
    const [places] = await Promise.all([gitPlaces(g), assertUntouched(g, steps)])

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
      drop()
      const aside = [...before, ...(await clearFolder(g, dir, steps, []).catch(() => []))]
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
        places,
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
  return tidied(g, () => going)
}
