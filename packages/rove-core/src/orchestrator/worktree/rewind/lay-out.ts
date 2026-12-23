import type { ExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import type { CheckpointRecord } from "@sma1lboy/rove-daemon/daemon/contracts/checkpoint-contracts.ts"
import { CheckpointError } from "../checkpoint-error.ts"
import { type CheckpointDeps, assertSafeWorkTree } from "../checkpoint.ts"
import { GITLINK, LINK, type RewindGit, hashFiles, treeEntries } from "./git-read.ts"
import { type FileState, foldersOf, permsOnDisk, readNotes, statesAt } from "./notes.ts"
import { sameName, treeChanges } from "./rewind-plan.ts"
import {
  type Step,
  behind,
  closeFolder,
  closeUp,
  fillFolder,
  forward,
  lfsCopies,
  moveAll,
  openFolder,
  relock,
  wantPerms,
} from "./work-folder.ts"

export async function layOut(
  deps: CheckpointDeps,
  exec: ExecHost,
  cwd: string,
  checkpoint: CheckpointRecord,
): Promise<void> {
  const g: RewindGit = { deps, exec, cwd }
  const git = (...args: string[]) => deps.runGit(exec, args, { cwd })
  const { tree, head = "HEAD" } = checkpoint
  const notes = await readNotes(g, checkpoint.notes)
  if (!notes) {
    await git("read-tree", "--reset", "-u", tree)
    await git("reset", "-q")
    return
  }
  const gitDir = await assertSafeWorkTree(deps, exec, cwd)
  const paths = (await treeEntries(g, tree)).filter((entry) => entry.mode !== GITLINK).map((entry) => entry.path)
  const [saved, changes] = await Promise.all([statesAt(g, tree, notes, paths), treeChanges(g, head, tree)])
  const gone = changes.filter((change) => change.to === null).map((change) => change.path)
  const isLink = (side: string | null) => side?.startsWith(LINK) === true
  const retyped = new Set(changes.filter(({ from, to }) => isLink(from) !== isLink(to)).map((change) => change.path))
  const copies = await lfsCopies(g, saved)
  const states = new Map(
    [...saved].map(([path, state]): [string, FileState] =>
      state.shape === "lfs" && !copies.has(path) ? [path, { ...state, shape: "raw" }] : [path, state],
    ),
  )
  const every = [...gone, ...paths]
  const [here, perms] = await Promise.all([hashFiles(g, every), permsOnDisk(g, tree)])
  const right = (path: string, sha: string | undefined) => {
    const state = states.get(path)
    if (!state) return sha === "-"
    const same = state.mode === LINK || perms.get(path) === state.perm
    return same && state.shape === "raw" && sha === state.sha
  }
  const same = await sameName(g)
  const leaving = new Set(gone.map(same))
  const leaves = (path: string) => leaving.has(same(path)) || behind(leaving, same(path))
  const todo = every.flatMap((path, i) => {
    const now = i >= gone.length && leaves(path) ? "-" : (here[i] ?? "")
    return right(path, now) && !retyped.has(path) ? [] : [{ path, from: now === "-" || now === "d" ? "" : now }]
  })
  const dir = await openFolder(g, gitDir)
  try {
    const shas = await fillFolder(
      g,
      dir,
      todo.map(({ path }) => {
        const state = states.get(path)
        return state ? { path, state } : { path }
      }),
    )
    const steps: Step[] = todo.map((step, i) => ({ ...step, to: shas[i] ?? "" }))
    const dirs = foldersOf(notes, paths)
    const { blocked } = await moveAll(g, dir, forward(steps), dirs, false)
    if (blocked.length > 0) throw new CheckpointError("CHECKPOINT_FAILED", `could not write ${blocked.join(", ")}`)
    await wantPerms(
      g,
      dir,
      dirs.filter(([name, perm]) => perms.get(name) !== perm),
    )
    await relock(g, dir)
    if (notes.staged) await git("read-tree", notes.staged)
    await deps.runGit(exec, ["update-index", "-q", "--refresh"], { cwd, allowFail: true })
    await closeUp(g, dir, steps)
  } finally {
    closeFolder(dir)
  }
}
