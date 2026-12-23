import { CheckpointError } from "../checkpoint-error.ts"
import { type RewindGit, chunks, must, read, treeEntries } from "./git-read.ts"
import { feedIndex, linesFrom } from "./temp-index.ts"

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
if [ -f "$3" ]; then cp -p -- "$3" "$1.lock" && mv -f -- "$1.lock" "$1" || { rm -f -- "$1.lock"; exit 1; }; else rm -f -- "$1.lock"; fi`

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

export interface Restaged {
  readonly index: string
  readonly taken: readonly string[]
}

export async function restage(
  g: RewindGit,
  temp: string,
  head: string,
  then: StagedThen | undefined,
  paths: readonly string[],
  written: Set<string>,
  undoing = false,
): Promise<Restaged> {
  const real = (await read(g, ["rev-parse", "--git-path", "index"])).trim()
  const [was, copy, next] = [`${temp}-was`, `${temp}-copy`, `${temp}-next`]
  if (paths.length === 0) return { index: was, taken: [] }
  const run = (script: string, ...args: readonly string[]) =>
    g.exec.run(["sh", "-c", script, "sh", ...args], { cwd: g.cwd })
  const before = await entriesIn(g, was, paths)
  const ours = undoing ? await entriesIn(g, next, paths) : before
  for (let tries = 0; tries < TRIES; tries++) {
    if (!undoing) written.clear()
    must(await run(COPY_INDEX, real, copy, next), "copying the staging area")
    const now = await entriesIn(g, copy, paths)
    const same = paths.filter(
      (path) => now.get(path) === ours.get(path) && !(undoing && now.get(path) === before.get(path)),
    )
    const taken = paths.filter((path) => now.get(path) !== ours.get(path) && now.get(path) !== before.get(path))
    if (undoing && same.length === 0) return { index: copy, taken }
    if (!undoing) for (const path of same) written.add(path)
    const lines = [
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
    ].sort((a, b) => Number(b.mode === "0") - Number(a.mode === "0"))
    await feedIndex(g, next, lines, `${temp}-lines`)
    await g.deps.runGit(g.exec, ["update-index", "-q", "--refresh"], {
      cwd: g.cwd,
      allowFail: true,
      env: { GIT_INDEX_FILE: next },
    })
    const swapped = await run(SWAP, real, copy, next)
    if (swapped.exitCode === 0) return { index: next, taken }
    if (swapped.exitCode !== 7) must(swapped, "updating the staging area")
    await new Promise((resolve) => setTimeout(resolve, PAUSE_MS))
  }
  throw new CheckpointError("CHECKPOINT_FAILED", "another program kept the staging area locked (index.lock)")
}

export async function everyPath(g: RewindGit, tree: string): Promise<string[]> {
  return (await treeEntries(g, tree)).map((entry) => entry.path)
}
