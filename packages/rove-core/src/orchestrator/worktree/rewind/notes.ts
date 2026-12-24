import { posix } from "node:path"
import { outputOf } from "@sma1lboy/rove-core/exec/one-trip.ts"
import {
  GITLINK,
  LINK,
  type RewindGit,
  type TreeEntry,
  chunks,
  entriesAt,
  hashFiles,
  must,
  read,
  readOr,
  script,
  shell,
  treeEntries,
  trip,
} from "./git-read.ts"
import { type IndexLine, type TempIndexGit, feedSteps, listBeside, onIndex, withTempIndex } from "./temp-index.ts"

export type Shape = "raw" | "crlf" | "lfs"

export interface FileState {
  readonly mode: string
  readonly sha: string
  readonly shape: Shape
  readonly perm?: string
}

export interface Notes {
  readonly there: readonly string[]
  readonly staged?: string
  readonly usual: readonly string[]
  readonly raw: ReadonlyMap<string, string>
  readonly shapes: ReadonlyMap<string, Shape>
  readonly perms: ReadonlyMap<string, string>
  readonly dirs: ReadonlyMap<string, string>
}

export interface Snapshot {
  readonly tree: string
  readonly staged: string
  readonly skipped: readonly string[]
  readonly large: readonly string[]
}

interface OnDisk {
  readonly kind: number
  readonly perm: string
  readonly size: number
}

const ON_DISK = `if stat -c %f . >/dev/null 2>&1; then set -- "$1" -c 'x%f %s %n//'; else set -- "$1" -f 'o%p %z %N//'; fi
git ls-tree -r -t -z --name-only "$1" | xargs -0 stat "$2" "$3" -- 2>/dev/null || :`
const THERE = `{ git ls-files -o -i --exclude-standard --directory -z; if [ "$1" ]; then cat "$1"; fi; } |
git hash-object -w --stdin`
const [FOLDER, FILE] = [0o040000, 0o100000]
const SHAPED = ["text", "eol", "ident", "filter", "working-tree-encoding"]
const HARD = ["ident", "filter", "working-tree-encoding"]
const REMEMBERED = 200_000
const everyLineEnds = new Map<string, number>()

function parseDisk(text: string): Map<string, OnDisk> {
  const found = new Map<string, OnDisk>()
  for (const row of text.split("//\n")) {
    const [, base, mode = "", size, name = ""] = /^([xo])(\w+) (\d+) ([\s\S]*)$/.exec(row) ?? []
    if (!base) continue
    const bits = Number.parseInt(mode, base === "x" ? 16 : 8)
    found.set(name, { kind: bits & 0o170000, perm: (bits & 0o7777).toString(8), size: Number(size) })
  }
  return found
}

function mostUsed(perms: Iterable<string>, otherwise: string): string {
  const seen = new Map<string, number>()
  for (const perm of perms) seen.set(perm, (seen.get(perm) ?? 0) + 1)
  const rank = (perm: string) => (seen.get(perm) ?? 0) + (perm === otherwise ? 0.5 : 0)
  return [...seen.keys()].sort((a, b) => rank(b) - rank(a))[0] ?? otherwise
}

async function shapedPaths(g: RewindGit, gitIdx: TempIndexGit, attrs: readonly string[]): Promise<Set<string>> {
  const none = `:(exclude,attr:${attrs.map((name) => `!${name}`).join(" ")})`
  const found = await gitIdx(["ls-files", "-z", "--", ".", none])
  if (found.exitCode === 0) return new Set(found.stdout.split("\0").filter(Boolean))
  const all = await gitIdx(["ls-files", "-z"])
  must(all, "git ls-files")
  return new Set(all.stdout.split("\0").filter(Boolean))
}

async function crlfOnly(gitIdx: TempIndexGit, paths: readonly string[]): Promise<Set<string>> {
  const hits = new Set<string>()
  for (const batch of chunks(paths, 500)) {
    const out = await gitIdx(["--literal-pathspecs", "ls-files", "--eol", "-z", "--", ...batch])
    if (out.exitCode !== 0) continue
    for (const row of out.stdout.split("\0"))
      if (/^i\/lf\s+w\/crlf\s/.test(row)) hits.add(row.slice(row.indexOf("\t") + 1))
  }
  return hits
}

async function shapesOf(
  g: RewindGit,
  gitIdx: TempIndexGit,
  now: Snapshot,
  onDisk: () => Promise<ReadonlyMap<string, OnDisk>>,
  whole: ReadonlySet<string>,
): Promise<{ raw: Map<string, string>; crlf: string[]; lfs: string[] }> {
  const [shaped, auto] = await Promise.all([
    shapedPaths(g, gitIdx, SHAPED),
    readOr(g, ["config", "core.autocrlf"]).then((value) => /true|input|yes|on|1/i.test(value)),
  ])
  if (shaped.size === 0 && !auto) return { raw: new Map(), crlf: [], lfs: [] }
  const [disk, hard, large, entries] = await Promise.all([
    onDisk(),
    shapedPaths(g, gitIdx, HARD),
    gitIdx(["ls-files", "-z", "--", ":(attr:filter=lfs)"]).then((out) => new Set(out.stdout.split("\0"))),
    treeEntries(g, now.tree, "-l"),
  ])
  const unsaved = new Set(now.large)
  const files = entries.filter(
    ({ mode, path }) =>
      mode !== GITLINK &&
      mode !== LINK &&
      !unsaved.has(path) &&
      disk.get(path)?.kind === FILE &&
      (auto || shaped.has(path)),
  )
  const resized = ({ path, size }: TreeEntry) => disk.get(path)?.size !== size
  const lfs = files.filter((file) => large.has(file.path) && resized(file)).map((file) => file.path)
  const pointers = new Set(lfs)
  const lineEnds = files.filter((file) => !hard.has(file.path) && resized(file))
  const added = ({ path, size = 0 }: TreeEntry) => (disk.get(path)?.size ?? 0) - size
  const known = (file: TreeEntry) => everyLineEnds.get(file.sha) === added(file)
  const crlf = await crlfOnly(
    gitIdx,
    lineEnds.filter((file) => !known(file)).map((file) => file.path),
  )
  if (everyLineEnds.size > REMEMBERED) everyLineEnds.clear()
  for (const file of lineEnds) if (crlf.has(file.path)) everyLineEnds.set(file.sha, added(file))
  const simple = lineEnds.filter((file) => known(file)).map((file) => file.path)
  const isSimple = new Set(simple)
  const check = files.filter((file) => hard.has(file.path) && !pointers.has(file.path))
  const hashes = await hashFiles(
    g,
    check.map((file) => file.path),
  )
  const save = [
    ...check.filter((file, i) => hashes[i] !== file.sha).map((file) => file.path),
    ...lineEnds.filter((file) => !isSimple.has(file.path)).map((file) => file.path),
    ...[...simple, ...lfs].filter((file) => whole.has(file)),
  ]
  const saved = await hashFiles(g, save, { save: true })
  const raw = new Map(
    save.flatMap((file, i) => ((saved[i]?.length ?? 0) > 1 ? [[file, saved[i] as string] as const] : [])),
  )
  const rest = (paths: readonly string[]) => paths.filter((file) => !raw.has(file))
  return { raw, crlf: rest(simple), lfs: rest(lfs) }
}

async function alreadyThere(g: RewindGit, { skipped, large }: Snapshot): Promise<string> {
  const what = "listing ignored files"
  const unsaved = [...skipped, ...large]
  if (unsaved.length === 0) return (await shell(g, what, THERE)).trim()
  return withTempIndex(g, async (_git, indexPath) => {
    const list = await listBeside(
      g,
      indexPath,
      unsaved.map((name) => `${name}/`),
    )
    return (await shell(g, what, THERE, [list])).trim()
  })
}

export const permsOnDisk = async (g: RewindGit, tree: string): Promise<ReadonlyMap<string, string>> =>
  new Map(
    [...parseDisk(await shell(g, "reading permissions", ON_DISK, [tree]))].map(([name, { perm }]) => [name, perm]),
  )

export async function takeNotes(
  g: RewindGit,
  gitIdx: TempIndexGit,
  now: Snapshot,
  whole: ReadonlySet<string> = new Set(),
): Promise<{ readonly notes: string; readonly repos: readonly string[] }> {
  const known = Promise.all([
    treeEntries(g, now.tree),
    shell(g, "reading permissions", ON_DISK, [now.tree]).then(parseDisk),
  ])
  const [[entries, disk], shapes, there] = await Promise.all([
    known,
    shapesOf(g, gitIdx, now, () => known.then(([, found]) => found), whole),
    alreadyThere(g, now),
  ])
  const perms = (mode: string) =>
    entries.flatMap((entry) => {
      const found = entry.mode === mode ? disk.get(entry.path) : undefined
      return found?.kind === FILE ? [[entry.path, found.perm] as const] : []
    })
  const folders = [...disk].flatMap(([name, found]) => (found.kind === FOLDER ? [[name, found.perm] as const] : []))
  const [plain, runs] = [perms("100644"), perms("100755")]
  const usual = [plain, runs, folders].map((list, i) =>
    mostUsed(
      list.map(([, perm]) => perm),
      i === 0 ? "644" : "755",
    ),
  )
  const line = (path: string, sha: string = there): IndexLine => ({ mode: "100644", sha, path })
  const own = [
    ...[...shapes.raw].map(([file, sha]) => line(`raw/${file}`, sha)),
    ...shapes.crlf.map((file) => line(`crlf/${file}`)),
    ...shapes.lfs.map((file) => line(`lfs/${file}`)),
    ...plain.filter(([, perm]) => perm !== usual[0]).map(([file, perm]) => line(`mode/${perm}/${file}`)),
    ...runs.filter(([, perm]) => perm !== usual[1]).map(([file, perm]) => line(`mode/${perm}/${file}`)),
    ...folders.filter(([, perm]) => perm !== usual[2]).map(([dir, perm]) => line(`dirs/${perm}/${dir}/=`)),
  ]
  const rows = (tree?: string) => [
    `100644 blob ${there}\tthere`,
    `100644 blob ${there}\tusual-${usual.join("-")}`,
    `040000 tree ${now.staged}\tstaged`,
    ...(tree ? [`040000 tree ${tree}\town`] : []),
  ]
  const make = (tree?: string) => script(g, "git mktree", `printf '%s\\n' "$@" | git mktree`, rows(tree))
  const made =
    own.length === 0
      ? await trip(g, [make()])
      : await withTempIndex(g, async (_git, indexPath) => {
          const steps = [...feedSteps(g, indexPath, own), onIndex(g, indexPath, ["write-tree"])]
          return trip(g, [...steps, make(outputOf(steps.length - 1))])
        })
  const notes = made.at(-1)?.stdout.trim() ?? ""
  return { notes, repos: entries.filter((entry) => entry.mode === GITLINK).map((entry) => entry.path) }
}

export async function readNotes(g: RewindGit, notes: string | undefined): Promise<Notes | undefined> {
  if (!notes) return undefined
  const inside = treeEntries(g, `${notes}:own`).catch((err: unknown) => ({ err }))
  const [listing, there, found] = await Promise.all([
    read(g, ["ls-tree", "-z", notes]),
    read(g, ["cat-file", "blob", `${notes}:there`]),
    inside,
  ])
  const top = listing.split("\0").filter(Boolean)
  const parts = new Map(top.map((row) => [row.slice(row.indexOf("\t") + 1), row.split(/[ \t]/)[2] ?? ""]))
  if ("err" in found && parts.has("own")) throw found.err
  const entries = "err" in found ? [] : found
  const raw = new Map<string, string>()
  const shapes = new Map<string, Shape>()
  const perms = new Map<string, string>()
  const dirs = new Map<string, string>()
  for (const { path, sha } of entries) {
    const [, kind, rest = ""] = /^(\w+)\/([\s\S]*)$/.exec(path) ?? []
    const [, perm = "", file = ""] = /^(\d+)\/([\s\S]*)$/.exec(rest) ?? []
    if (kind === "raw") raw.set(rest, sha)
    else if (kind === "crlf" || kind === "lfs") shapes.set(rest, kind)
    else if (kind === "mode") perms.set(file, perm)
    else if (kind === "dirs") dirs.set(file.slice(0, -2), perm)
  }
  const usual =
    [...parts.keys()]
      .find((name) => name.startsWith("usual-"))
      ?.split("-")
      .slice(1) ?? []
  const listed = there.split("\0").filter(Boolean)
  return {
    there: listed.filter((name, i) => !(name.endsWith("/") && listed[i + 1]?.startsWith(name))),
    usual,
    raw,
    shapes,
    perms,
    dirs,
    staged: parts.get("staged"),
  }
}

export async function statesAt(
  g: RewindGit,
  tree: string,
  noted: Notes | undefined | Promise<Notes | undefined>,
  paths: readonly string[],
): Promise<Map<string, FileState>> {
  const states = new Map<string, FileState>()
  const [entries, notes] = await Promise.all([entriesAt(g, tree, paths), noted])
  for (const [path, { mode, sha }] of entries) {
    const perm = mode === LINK ? undefined : (notes?.perms.get(path) ?? notes?.usual[mode === "100755" ? 1 : 0])
    states.set(path, {
      mode,
      sha: notes?.raw.get(path) ?? sha,
      shape: notes?.shapes.get(path) ?? "raw",
      ...(perm ? { perm } : {}),
    })
  }
  return states
}

export function foldersOf(notes: Notes | undefined, paths: Iterable<string>): (readonly [string, string])[] {
  const usual = notes?.usual[2]
  if (!usual) return []
  const found = new Set<string>()
  for (const file of paths)
    for (let dir = posix.dirname(file); dir !== "." && !found.has(dir); dir = posix.dirname(dir)) found.add(dir)
  return [...found].map((dir) => [dir, notes.dirs.get(dir) ?? usual] as const)
}
