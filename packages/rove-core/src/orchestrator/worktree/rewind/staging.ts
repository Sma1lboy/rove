import { CheckpointError } from "../checkpoint-error.ts"
import { type NamedStep, type RewindGit, chunks, must, script, shell, treeEntries, trip } from "./git-read.ts"
import { type IndexLine, feedSteps, gitPath, linesFrom, onIndex } from "./temp-index.ts"

export interface StagedThen {
  readonly tree: string
  readonly paths: ReadonlySet<string>
}

const TRIES = 100
const PAUSE_MS = 50

const COPY_INDEX = `if [ -f "$1" ]; then cp -p -- "$1" "$2" && cp -p -- "$1" "$3"; else rm -f -- "$2" "$3"; fi`
const SWAP = `same() { [ -f "$1" ] || { [ ! -f "$2" ]; return; }; [ "$(git hash-object --no-filters -- "$1")" = "$(git hash-object --no-filters -- "$2")" ]; }
(set -C; : > "$1.lock") 2>/dev/null || exit 7
if ! same "$1" "$2"; then rm -f -- "$1.lock"; exit 7; fi
if [ -f "$3" ]; then cp -p -- "$3" "$1.lock" && : > "$4" && mv -f -- "$1.lock" "$1" || { rm -f -- "$1.lock"; exit 1; }; else rm -f -- "$1.lock"; fi`

async function entriesIn(
  g: RewindGit,
  index: string,
  paths: readonly string[],
  first: readonly NamedStep[] = [],
): Promise<Map<string, string>> {
  const list = ["--literal-pathspecs", "ls-files", "-s", "-z", "--"]
  const steps = chunks(paths).map((batch) => onIndex(g, index, [...list, ...batch], { readOnly: true }))
  const found = new Map<string, string>()
  for (const out of (await trip(g, [...first, ...steps])).slice(first.length))
    for (const row of out.stdout.split("\0")) if (row) found.set(row.slice(row.indexOf("\t") + 1), row)
  return found
}

type Entries = ReadonlyMap<string, string>
interface Rewrite {
  readonly index: string
  readonly taken: readonly string[]
}

async function rewriteIndex(
  g: RewindGit,
  [copy, next, mark]: readonly [string, string, string],
  paths: readonly string[],
  known: Promise<{ readonly ours: Entries; readonly before: Entries }>,
  linesFor: (paths: readonly string[]) => Promise<readonly IndexLine[]>,
): Promise<Rewrite> {
  const real = await gitPath(g, "index")
  if (!real) throw new CheckpointError("CHECKPOINT_FAILED", "the staging area was not found")
  const copying = script(g, "copying the staging area", COPY_INDEX, [real, copy, next])
  const swapping = script(g, "updating the staging area", SWAP, [real, copy, next, mark])
  for (let tries = 0; tries < TRIES; tries++) {
    const [now, { ours, before }] = await Promise.all([entriesIn(g, copy, paths, [copying]), known])
    const same = paths.filter((path) => now.get(path) === ours.get(path))
    const taken = paths.filter((path) => now.get(path) !== ours.get(path) && now.get(path) !== before.get(path))
    if (same.length === 0 && ours !== before) return { index: copy, taken }
    const lines = [...(await linesFor(same))].sort((a, b) => Number(b.mode === "0") - Number(a.mode === "0"))
    const refresh = { ...onIndex(g, next, ["update-index", "-q", "--refresh"]), soft: true }
    await trip(g, [...feedSteps(g, next, lines), refresh])
    const swapped = await swapping.run(g.exec)
    if (swapped.exitCode === 0) return { index: next, taken }
    if (swapped.exitCode !== 7) must(swapped, swapping.what)
    await new Promise((resolve) => setTimeout(resolve, PAUSE_MS))
  }
  throw new CheckpointError("CHECKPOINT_FAILED", "another program kept the staging area locked (index.lock)")
}

export async function restage(
  g: RewindGit,
  dir: string,
  was: string,
  head: string,
  then: StagedThen | undefined,
  paths: readonly string[],
): Promise<Rewrite> {
  if (paths.length === 0) return { index: was, taken: [] }
  const known = entriesIn(g, was, paths).then((before) => ({ ours: before, before }))
  const files = [`${dir}/index-copy`, `${dir}/index-next`, `${dir}/index-set`] as const
  return rewriteIndex(g, files, paths, known, async (same) => {
    const from = (tree: string, pick: (path: string) => boolean) => linesFrom(g, tree, same.filter(pick))
    const [atHead, atThen] = await Promise.all([
      from(head, (path) => !then?.paths.has(path)),
      then ? from(then.tree, (path) => then.paths.has(path)) : [],
    ])
    return [...atHead, ...atThen]
  })
}

export async function unstage(g: RewindGit, dir: string, paths: readonly string[]): Promise<readonly string[]> {
  if ((await shell(g, "looking at the staging area", 'if [ -e "$1" ]; then echo y; fi', [`${dir}/index-set`])) === "")
    return []
  const [ours, before] = await Promise.all(
    ["index-next", "index-copy"].map((name) => entriesIn(g, `${dir}/${name}`, paths)),
  )
  if (!ours || !before) return []
  const mine = paths.filter((path) => ours.get(path) !== before.get(path))
  if (mine.length === 0) return []
  const files = [`${dir}/index-now`, `${dir}/index-back`, `${dir}/index-set`] as const
  const { taken } = await rewriteIndex(g, files, mine, Promise.resolve({ ours, before }), async (same) =>
    same.map((path) => {
      const row = before.get(path) ?? ours.get(path) ?? ""
      const [mode = "", sha = ""] = row.split(" ")
      return before.has(path) ? { mode, sha, path } : { mode: "0", sha: "0".repeat(sha.length), path }
    }),
  )
  return taken
}

export async function everyPath(g: RewindGit, tree: string): Promise<string[]> {
  return (await treeEntries(g, tree)).map((entry) => entry.path)
}
