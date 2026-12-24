import {
  type CheckpointRecord,
  type RewindRequest,
  follows,
} from "@sma1lboy/rove-daemon/daemon/contracts/checkpoint-contracts.ts"
import { type RewindGit, read } from "./git-read.ts"
import { type Notes, foldersOf, readNotes } from "./notes.ts"
import { type Toucher, combine, toucherOf } from "./rewind-plan.ts"

export async function foldersBack(
  g: RewindGit,
  { trail, now, target, req }: { trail: readonly CheckpointRecord[]; now: Notes; target: Notes; req: RewindRequest },
  paths: readonly string[],
): Promise<readonly (readonly [string, string])[]> {
  const permIn = (notes: Notes | undefined, dir: string) => notes && (notes.dirs.get(dir) ?? notes.usual[2])
  const differ = foldersOf(target, paths).filter(([dir, perm]) => permIn(now, dir) !== perm)
  const [since] = trail
  if (differ.length === 0 || !since) return []
  const names = differ.map(([dir]) => dir)
  const tree = (at: string) =>
    read(g, ["--literal-pathspecs", "ls-tree", "-z", "--name-only", "--full-tree", at, "--", ...names])
  const [listed, past] = await Promise.all([
    tree(since.tree),
    Promise.all(trail.map((record) => readNotes(g, record.notes))),
  ])
  const then = new Set(listed.split("\0"))
  const mine = (dir: string) => {
    const who = [...past.slice(1), now].flatMap((notes, i) => {
      if (notes && permIn(notes, dir) === permIn(past[i], dir)) return []
      const [before, record] = [trail[i], trail[i + 1]]
      return [toucherOf(record ? (follows(before, record) ? record.by : undefined) : req.running, req)]
    })
    const [first, ...rest] = who
    const toucher = rest.reduce<Toucher | undefined>(combine, first)
    return toucher === "hand" ? req.includeHand === true : toucher !== "other"
  }
  return differ.filter(([dir]) => then.has(dir) && (req.who === undefined || mine(dir)))
}
