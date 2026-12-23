import type { ExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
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
import { type RewindGit, hashFiles, must, oneCase, read } from "./git-read.ts"
import { type Notes, foldersOf, readNotes, statesAt, takeNotes } from "./notes.ts"
import { baseOf, drawPlan, findTarget, treeChanges } from "./rewind-plan.ts"
import { type StagedThen, everyPath, restage } from "./staging.ts"
import { feedIndex, linesFrom, withTempIndex } from "./temp-index.ts"
import {
  type Step,
  behind,
  changedAside,
  closeFolder,
  closeUp,
  fillFolder,
  forward,
  markDone,
  markOpen,
  moveAll,
  movesBack,
  openFolder,
  relock,
  settleFolders,
  writeManifest,
} from "./work-folder.ts"

export async function planRewind(
  deps: CheckpointDeps,
  exec: ExecHost,
  cwd: string,
  taskId: string,
  req: RewindRequest,
): Promise<RewindPlan> {
  const g: RewindGit = { deps, exec, cwd }
  const aside = await settleFolders(g, await assertSafeWorkTree(deps, exec, cwd))
  const all = await listCheckpoints(deps, exec, cwd, taskId)
  const { target } = findTarget(all, taskId, req)
  const head = await headCommit(deps, exec, cwd)
  const [now, notes] = await Promise.all([
    withTempIndex(g, (gitIdx, indexPath) => fillIndex(deps, exec, cwd, head, gitIdx, indexPath)),
    readNotes(g, target.notes),
  ])
  const plan = await drawPlan(g, all, taskId, req, { ...now, head }, notes)
  return { ...plan, ...(aside.length > 0 ? { aside } : {}) }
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

async function notesAfter(g: RewindGit, index: string, tree: string, skipped: readonly string[]): Promise<string> {
  return withTempIndex(g, async (gitIdx) => {
    must(await gitIdx(["read-tree", tree]), "read-tree")
    const staged = await gitIdx(["write-tree"], { GIT_INDEX_FILE: index })
    must(staged, "write-tree")
    return (await takeNotes(g, gitIdx, { tree, staged: staged.stdout.trim(), skipped })).notes
  })
}

const UNCHANGED = "nothing was changed: "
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
  exec: ExecHost,
  cwd: string,
  taskId: string,
  req: RewindRequest,
): Promise<RewindResult> {
  const g: RewindGit = { deps, exec, cwd }
  const gitDir = await assertSafeWorkTree(deps, exec, cwd)
  const before = await settleFolders(g, gitDir)
  const all = await listCheckpoints(deps, exec, cwd, taskId)
  const { target } = findTarget(all, taskId, req)
  const head = await headCommit(deps, exec, cwd)

  return await withTempIndex(g, async (gitIdx, indexPath) => {
    const now = await fillIndex(deps, exec, cwd, head, gitIdx, indexPath, `${indexPath}-was`)
    const targetNotes = await readNotes(g, target.notes)
    const plan = await drawPlan(g, all, taskId, req, { ...now, head }, targetNotes)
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

    const dirsNow = foldersOf(nowNotes, from.keys())
    const dir = await openFolder(g, gitDir)
    const mark = { head, ...(req.who ? { who: req.who } : {}) }
    let undo: CheckpointRecord | undefined
    const written = new Set<string>()
    const putBack = async (): Promise<{ left: string[]; kept: string[] }> => {
      await markOpen(g, dir)
      const { moved, back } = await movesBack(g, dir, steps)
      const { done } = await moveAll(g, dir, back, dirsNow, true)
      await relock(g, dir)
      const left = moved.filter((path) => !done.has(path))
      const staged: string[] = []
      if (written.size > 0 && undo) {
        const then = await stagedAt(g, undo, nowNotes)
        const still = new Set(left)
        const mine = [...written].filter((path) => !still.has(path))
        staged.push(...(await restage(g, indexPath, head, then, mine, written, true)).taken)
      }
      return { left: [...left, ...staged], kept: await closeUp(g, dir, steps, left) }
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
        steps[i] = { ...(steps[i] as Step), to: sha }
      })
      await writeManifest(g, dir, { files: steps, dirs: dirsNow })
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
      const { index } = await restage(g, indexPath, head, stagedThen, paths, written)
      await relock(g, dir)
      await markDone(g, dir)
      await recordCheckpoint(deps, exec, cwd, taskId, {
        ...mark,
        kind: "rewind",
        tree: mixed,
        notes: await notesAfter(g, index, mixed, now.skipped),
        last: undo.n,
        of: undo.n,
        by: req.who ? [req.who] : [],
      })
      const aside = [...before, ...(await closeUp(g, dir, steps))]
      const uncaptured = [...repos, ...now.skipped]
      return { target, undo, uncaptured, files: plan.files, ...(aside.length > 0 ? { aside } : {}) }
    } catch (err) {
      const why =
        err instanceof Error ? err.message.replace(/^CHECKPOINT_\w+: /, "").replace(UNCHANGED, "") : String(err)
      const point = undo ? `; checkpoint ${undo.n} holds them as they were` : ""
      const back = await putBack().catch((failed: unknown) => failed)
      if (back instanceof Error || !(back && typeof back === "object" && "left" in back))
        throw new CheckpointError(
          "CHECKPOINT_FAILED",
          `${why}; some files could not be put back (${String(back)})${point}`,
        )
      const { left, kept } = back as { left: string[]; kept: string[] }
      const aside = kept.length > 0 ? `; a copy is kept in ${kept.join(", ")}` : ""
      if (left.length > 0)
        throw new CheckpointError(
          "CHECKPOINT_FAILED",
          `${why}; some files could not be put back because someone changed them meanwhile: ${left.join(", ")}${point}${aside}`,
        )
      if (undo) await deps.runGit(exec, ["update-ref", "-d", undo.ref], { cwd, allowFail: true })
      if (err instanceof CheckpointError && err.code === "CHECKPOINT_REFUSED")
        throw new CheckpointError("CHECKPOINT_REFUSED", `${UNCHANGED}${why}${aside}`)
      throw new CheckpointError("CHECKPOINT_FAILED", `${why}; every file was put back${aside}`)
    } finally {
      closeFolder(dir)
    }
  })
}
