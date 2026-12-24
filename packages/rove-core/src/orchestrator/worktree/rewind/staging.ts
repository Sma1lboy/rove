import { CheckpointError } from "../checkpoint-error.ts"
import { type RewindGit, chunks, must, read, shell, treeEntries } from "./git-read.ts"
import { type IndexLine, feedIndex, linesFrom } from "./temp-index.ts"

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

async function entriesIn(g: RewindGit, index: string, paths: readonly string[]): Promise<Map<string, string>> {
  const found = new Map<string, string>()
  for (const batch of chunks(paths)) {
    const out = await g.deps.runGit(g.exec, ["--literal-pathspecs", "ls-files", "-s", "-z", "--", ...batch], {
      cwd: g.cwd,
      allowFail: true,
      readOnly: true,
      env: { GIT_INDEX_FILE: index },
    })
    must(out, "git ls-files")
    for (const row of out.stdout.split("\0")) if (row) found.set(row.slice(row.indexOf("\t") + 1), row)
  }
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
  { ours, before }: { readonly ours: Entries; readonly before: Entries },
  linesFor: (paths: readonly string[]) => Promise<readonly IndexLine[]>,
): Promise<Rewrite> {
  const real = (await read(g, ["rev-parse", "--git-path", "index"])).trim()
  const run = (script: string, ...args: readonly string[]) =>
    g.exec.run(["sh", "-c", script, "sh", ...args], { cwd: g.cwd })
  for (let tries = 0; tries < TRIES; tries++) {
    must(await run(COPY_INDEX, real, copy, next), "copying the staging area")
    const now = await entriesIn(g, copy, paths)
    const same = paths.filter((path) => now.get(path) === ours.get(path))
    const taken = paths.filter((path) => now.get(path) !== ours.get(path) && now.get(path) !== before.get(path))
    if (same.length === 0 && ours !== before) return { index: copy, taken }
    const lines = [...(await linesFor(same))].sort((a, b) => Number(b.mode === "0") - Number(a.mode === "0"))
    await feedIndex(g, next, lines)
    await g.deps.runGit(g.exec, ["update-index", "-q", "--refresh"], {
      cwd: g.cwd,
      allowFail: true,
      env: { GIT_INDEX_FILE: next },
    })
    const swapped = await run(SWAP, real, copy, next, mark)
    if (swapped.exitCode === 0) return { index: next, taken }
    if (swapped.exitCode !== 7) must(swapped, "updating the staging area")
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
  const before = await entriesIn(g, was, paths)
  const files = [`${dir}/index-copy`, `${dir}/index-next`, `${dir}/index-set`] as const
  return rewriteIndex(g, files, paths, { ours: before, before }, async (same) => [
    ...(await linesFrom(
      g,
      head,
      same.filter((path) => !then?.paths.has(path)),
    )),
    ...(then
      ? await linesFrom(
          g,
          then.tree,
          same.filter((path) => then.paths.has(path)),
        )
      : []),
  ])
}

export async function unstage(g: RewindGit, dir: string, paths: readonly string[]): Promise<readonly string[]> {
  if ((await shell(g, "looking at the staging area", 'if [ -e "$1" ]; then echo y; fi', [`${dir}/index-set`])) === "")
    return []
  const ours = await entriesIn(g, `${dir}/index-next`, paths)
  const before = await entriesIn(g, `${dir}/index-copy`, paths)
  const mine = paths.filter((path) => ours.get(path) !== before.get(path))
  if (mine.length === 0) return []
  const files = [`${dir}/index-now`, `${dir}/index-back`, `${dir}/index-set`] as const
  const { taken } = await rewriteIndex(g, files, mine, { ours, before }, async (same) =>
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
