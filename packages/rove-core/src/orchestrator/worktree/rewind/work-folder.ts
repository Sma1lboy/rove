import { createHash } from "node:crypto"
import { hostname } from "node:os"
import { posix } from "node:path"
import type { ExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { startedBy } from "@sma1lboy/rove-daemon/daemon/infra/process-record.ts"
import { CheckpointError } from "../checkpoint-error.ts"
import { LINK, type RewindGit, chunks, hashFiles, must, oneCase, putText, shell, trip } from "./git-read.ts"
import { type Move, PLAIN, moveFiles, removeAt } from "./move-files.ts"
import type { FileState } from "./notes.ts"
import { feedSteps, withTempIndex } from "./temp-index.ts"

export interface Step {
  readonly path: string
  readonly from: string
  readonly to: string
  readonly perm?: string
}

type Perms = readonly (readonly [string, string])[]

export interface Manifest {
  readonly files: readonly Step[]
  readonly dirs: Perms
  readonly chmods?: Perms
  readonly made?: { readonly task: string; readonly after: number; readonly tree: string }
}

export const NAME = "rove-rewind-"
const PIECE = 30_000
const ELSEWHERE_MS = 3600_000
const HOST = createHash("sha256").update(hostname()).digest("hex").slice(0, 8)
const open = new Set<string>()

const OPEN = `dev() { stat -c %d "$1" 2>/dev/null || stat -f %d "$1"; }
umask 077
if [ "$(dev "$1")" = "$(dev .)" ]; then d=$1/$2; mkdir "$d"
else d=$(pwd -P)/.$2; mkdir "$d" && printf '*\\n' > "$d/.gitignore"; fi &&
mkdir "$d/in" "$d/out" "$d/back" && printf %s "$d"`

export async function openFolder(g: RewindGit, gitDir: string): Promise<string> {
  const name = `${NAME}${process.pid}-${Date.now().toString(36)}-${HOST}-${Math.random().toString(36).slice(2, 8)}`
  open.add(name)
  return shell(g, "making a folder for the files", OPEN, [gitDir, name]).catch((err: unknown) => {
    open.delete(name)
    throw err
  })
}

export const closeFolder = (dir: string): boolean => open.delete(nameOf(dir))

export const nameOf = (dir: string) => dir.slice(dir.lastIndexOf(NAME))

export function inUse(name: string): boolean {
  if (open.has(name)) return true
  const [pid, at = "", host] = name.slice(NAME.length).split("-")
  const madeAt = Number.parseInt(at, 36) || 0
  if (host !== HOST) return Date.now() - madeAt < ELSEWHERE_MS
  return Number(pid) !== process.pid && startedBy(Number(pid), madeAt)
}

export async function writeManifest(g: RewindGit, dir: string, manifest: Manifest): Promise<void> {
  const text = JSON.stringify(manifest).replace(
    /[\u0080-\uffff]/g,
    (unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, "0")}`,
  )
  const pieces = Array.from({ length: Math.ceil(text.length / PIECE) }, (_, i) =>
    text.slice(i * PIECE, (i + 1) * PIECE),
  )
  for (const [i, piece] of pieces.entries()) await putText(g, `${dir}/moves`, [piece], i > 0)
}

const LEFT =
  'cd "$1" || exit 1; if [ -e done ]; then printf done; fi; printf "\\n"; if [ -f moves ]; then cat moves; fi'

export async function readLeft(
  g: RewindGit,
  dir: string,
): Promise<{ readonly done: boolean; readonly manifest?: Manifest }> {
  const [mark, ...rest] = (await shell(g, "reading a list", LEFT, [dir])).split("\n")
  try {
    return { done: mark === "done", manifest: JSON.parse(rest.join("\n").replaceAll("\0", "")) as Manifest }
  } catch {
    return { done: mark === "done" }
  }
}

export const isDone = async (g: RewindGit, dir: string): Promise<boolean> => (await readLeft(g, dir)).done

export const markDone = (g: RewindGit, dir: string): Promise<void> => putText(g, `${dir}/done`, ["done"])

export const markOpen = async (g: RewindGit, dir: string): Promise<void> =>
  must(await g.exec.run(["rm", "-f", `${dir}/done`], { cwd: g.cwd }), "putting files back")

export const outName = (path: string) => `out/${path}`
export const backName = (path: string) => `back/${path}`

export const forward = (steps: readonly Step[]): Move[] =>
  steps.map(({ path, from, to }, i) => ({
    path,
    ...(from ? { aside: outName(path) } : {}),
    ...(to ? { from: `in/${i}` } : {}),
  }))

export const behind = (held: ReadonlySet<string>, path: string): boolean =>
  path.split("/").some((_, i, parts) => i > 0 && held.has(parts.slice(0, i).join("/")))

export const PERM = 'perm() { stat -c %a "$1" 2>/dev/null || stat -f %Lp "$1"; }'
const UNLOCK = `${PLAIN}
${PERM}
w=$1; shift; for d; do if plain "$d/x" && [ -d "$d" ] && { [ ! -w "$d" ] || [ ! -x "$d" ]; }; then
p=$(perm "$d") && printf '%s\\0%s\\0' "$d" "$p" >> "$w/perms" && chmod u+rwx "./$d" 2>/dev/null; fi; done; :`
const MAKE = `${PLAIN}
w=$1; shift; while [ $# -gt 0 ]; do if plain "$1/x" && [ ! -e "$1" ]; then case $1 in */*) mkdir -p -- "\${1%/*}" ;; esac
printf '%s\\0%s\\0' "$1" "$2" >> "$w/perms" && mkdir -m 700 -- "$1"; fi; shift 2; done; :`
const RELOCK = `${PLAIN}
while [ $# -gt 0 ]; do if plain "$1/x" && [ -d "$1" ]; then chmod "$2" "./$1"; fi; shift 2; done; :`

export async function relock(g: RewindGit, dir: string): Promise<void> {
  const parts = ((await g.exec.readFile(`${dir}/perms`)) ?? "").split("\0")
  const perms = new Map<string, string>()
  for (let i = 0; i + 1 < parts.length; i += 2) perms.set(parts[i] ?? "", parts[i + 1] ?? "")
  const deepestFirst = [...perms].sort((a, b) => b[0].length - a[0].length)
  for (const batch of chunks(deepestFirst)) await shell(g, "setting folder permissions", RELOCK, batch.flat())
}

export const wantPerms = (g: RewindGit, dir: string, perms: Perms): Promise<void> =>
  putText(g, `${dir}/perms`, perms.flat(), true)

export async function moveAll(
  g: RewindGit,
  dir: string,
  moves: readonly Move[],
  dirs: Perms,
  all: boolean,
): Promise<{ done: Set<string>; blocked: readonly string[] }> {
  const above = new Set(
    moves.flatMap(({ path }) => {
      const parts = path.split("/")
      return parts.slice(1).map((_, i) => parts.slice(0, i + 1).join("/"))
    }),
  )
  for (const batch of chunks([...above].sort((a, b) => a.length - b.length)))
    await shell(g, "opening folders", UNLOCK, [dir, ...batch])
  const gone = await moveFiles(
    g.exec,
    g.cwd,
    dir,
    moves.filter((move) => !move.from),
    all,
  )
  const done = new Set(gone.done.map((move) => move.path))
  if (gone.blocked.length > 0 && !all) return { done, blocked: gone.blocked }
  const coming = moves.filter((move) => move.from)
  for (const batch of chunks([...dirs].sort((a, b) => a[0].length - b[0].length)))
    await shell(g, "making folders", MAKE, [dir, ...batch.flat()])
  const came = await moveFiles(g.exec, g.cwd, dir, coming, all)
  for (const move of came.done) done.add(move.path)
  return { done, blocked: [...gone.blocked, ...came.blocked] }
}

export async function changedAside(g: RewindGit, dir: string, steps: readonly Step[]): Promise<string[]> {
  const taken = steps.filter((step) => step.from)
  const found = await hashFiles(
    g,
    taken.map(({ path }) => `${dir}/${outName(path)}`),
  )
  return taken.filter(({ from }, i) => found[i] !== "-" && found[i] !== from).map(({ path }) => path)
}

const INSIDE = `cd "$1" || exit 1
for d in out back; do if [ -d "$d" ]; then find "$d" ! -type d -print0 || exit 1; fi; done`

export async function clearFolder(
  g: RewindGit,
  dir: string,
  steps: readonly Step[],
  keep: readonly string[],
): Promise<string[]> {
  const names = (await shell(g, "looking at files kept aside", INSIDE, [dir])).split("\0").filter(Boolean)
  const saved = new Map<string, Set<string>>()
  for (const { path, from, to } of steps)
    for (const name of [outName(path), backName(path)])
      saved.set(oneCase(name), new Set([...(saved.get(oneCase(name)) ?? []), from, to]))
  const held = new Set(keep.map(outName))
  const found = await hashFiles(
    g,
    names.map((name) => `${dir}/${name}`),
  )
  const spare = (name: string, i: number) =>
    !held.has(name) && (found[i] === "-" || saved.get(oneCase(name))?.has(found[i] ?? "?") === true)
  const kept = names.filter((name, i) => !spare(name, i))
  if (kept.length === 0) {
    await g.exec.run(["rm", "-rf", dir], { cwd: g.cwd })
    return []
  }
  await removeAt(g.exec, dir, names.filter(spare))
  return kept.map((name) => `${dir}/${name}`)
}

export async function closeUp(
  g: RewindGit,
  dir: string,
  steps: readonly Step[],
  notBack: readonly string[] = [],
): Promise<string[]> {
  const here = await hashFiles(g, notBack)
  const away = notBack.filter((_, i) => here[i] === "-")
  if (away.length === 0) await markDone(g, dir)
  return clearFolder(g, dir, steps, away)
}

const LFS = `store=$(git config lfs.storage); common=$(git rev-parse --git-common-dir)
case $store in '') store=$common/lfs ;; /*) ;; *) store=$common/$store ;; esac
for b; do p=$(git cat-file blob "$b"); id=$(printf '%s\\n' "$p" | sed -n 's/^oid sha256://p')
size=$(printf '%s\\n' "$p" | sed -n 's/^size //p'); r=\${id#??}; f=$store/objects/\${id%"$r"}/\${r%"\${r#??}"}/$id
if [ "$id" ] && [ -f "$f" ] && [ "$(wc -c < "$f")" -eq "$size" ]; then printf '%s\\n' "$f"; else echo -; fi; done`

export async function lfsCopies(g: RewindGit, states: ReadonlyMap<string, FileState>): Promise<Map<string, string>> {
  const large = [...states].filter(([, state]) => state.shape === "lfs")
  const found = new Map<string, string>()
  for (const batch of chunks(large)) {
    const out = await shell(
      g,
      "looking for large files",
      LFS,
      batch.map(([, state]) => state.sha),
    )
    out.split("\n").forEach((file, i) => {
      const path = batch[i]?.[0]
      if (path !== undefined && file && file !== "-") found.set(path, file)
    })
  }
  return found
}

const CRLF = `n=$(git cat-file blob "$1" | wc -l) && size=$(($(git cat-file -s "$1") + n)) &&
git cat-file blob "$1" | LC_ALL=C sed "s/\\$/$(printf '\\r')/" | head -c "$size" > "$2" && [ "$(wc -c < "$2")" -eq "$size" ]`
const COPY = 'while [ $# -gt 0 ]; do cp -- "$1" "$2" || exit 1; shift 2; done'
const PLAIN_BYTES = ["-c", "core.attributesFile=/dev/null", "-c", "core.eol=lf"]
const GIT_PLACES = `(cd "$(git rev-parse --git-dir)" && pwd -P) || exit 1
if [ -s "$(git rev-parse --git-path info/attributes)" ]; then echo rules; fi`

export const gitPlaces = async (g: RewindGit): Promise<readonly string[]> =>
  (await shell(g, "looking for the Git directory", GIT_PLACES)).split("\n")

export async function fillFolder(
  g: RewindGit,
  dir: string,
  wanted: readonly { readonly path: string; readonly state?: FileState }[],
  places?: readonly string[],
): Promise<string[]> {
  const files = wanted.flatMap(({ path, state }, i) => (state ? [{ i, path, state, file: `${dir}/in/${i}` }] : []))
  const [gitDir = "", rules = ""] = places ?? (await gitPlaces(g))
  const into = `${dir}/in`
  for (const shape of ["raw", "crlf"] as const) {
    if (shape === "crlf" && rules) continue
    const lines = files.flatMap(({ i, state }) =>
      state.shape === shape ? [{ mode: state.mode, sha: state.sha, path: String(i) }] : [],
    )
    if (lines.length === 0) continue
    await withTempIndex(g, async (_git, indexPath) => {
      const convert = `core.autocrlf=${shape === "crlf"}`
      const env = {
        GIT_DIR: gitDir,
        GIT_WORK_TREE: into,
        GIT_ATTR_NOSYSTEM: "1",
        GIT_INDEX_FILE: posix.resolve(g.cwd, indexPath),
      }
      const args = [...PLAIN_BYTES, "-c", convert, "checkout-index", "-q", "-a"]
      const write = (exec: ExecHost) => g.deps.runGit(exec, args, { cwd: into, allowFail: true, env })
      await trip(g, [...feedSteps(g, indexPath, lines), { what: "writing files", run: write }])
    })
  }
  const copies = await lfsCopies(g, new Map(files.map(({ path, state }) => [path, state])))
  const large = files.filter((file) => file.state.shape === "lfs")
  for (const batch of chunks(large)) {
    const pairs = batch.flatMap(({ path, file }) => [copies.get(path) ?? "", file])
    await shell(g, "copying large files", COPY, pairs)
  }
  const hash = (list: typeof files) =>
    hashFiles(
      g,
      list.map(({ file }) => file),
    )
  const got = await hash(files)
  const wrong = ({ shape, sha }: FileState, found: string | undefined) =>
    shape === "raw" ? found !== sha : shape === "crlf" && (rules !== "" || found === sha)
  const off = files.filter(({ state }, n) => wrong(state, got[n]))
  for (const { state, file } of off)
    await shell(g, "writing a file", state.shape === "raw" ? 'git cat-file blob "$1" > "$2"' : CRLF, [state.sha, file])
  const sure = off.length > 0 ? await hash(files) : got
  const shas = wanted.map(() => "")
  files.forEach(({ i, path, state }, n) => {
    const sha = sure[n] ?? "-"
    if (sha === "-" || (sha === state.sha) !== (state.shape === "raw"))
      throw new CheckpointError("CHECKPOINT_FAILED", `writing ${path} failed: its content could not be read back`)
    shas[i] = sha
  })
  const withPerm = files.filter(({ state }) => state.perm && state.mode !== LINK)
  const perms = [...new Set(withPerm.map(({ state }) => state.perm ?? ""))].flatMap((perm) =>
    chunks(withPerm.filter(({ state }) => state.perm === perm)).map((batch) => [
      perm,
      ...batch.map(({ file }) => file),
    ]),
  )
  for (const out of await Promise.all(perms.map((args) => g.exec.run(["chmod", ...args], { cwd: g.cwd }))))
    must(out, "chmod")
  return shas
}
