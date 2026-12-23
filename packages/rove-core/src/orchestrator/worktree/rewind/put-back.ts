import { readFile, readdir } from "node:fs/promises"
import path from "node:path"
import { CheckpointError } from "../checkpoint-error.ts"
import { type RewindGit, hashFiles, must, oneCase, read, shell } from "./git-read.ts"
import type { Move } from "./move-files.ts"
import { unstage } from "./staging.ts"
import {
  type Manifest,
  NAME,
  PERM,
  type Step,
  backName,
  behind,
  clearFolder,
  closeUp,
  inUse,
  markOpen,
  moveAll,
  nameOf,
  outName,
  readLeft,
  relock,
  wantPerms,
} from "./work-folder.ts"

const WAIT = `: > "$1/stop" || exit 1; [ -s "$1/mover" ] || exit 0; p=$(cat "$1/mover") i=0
moving() { [ "$p" != $$ ] && kill -0 "$p" 2>/dev/null || return 1
if [ -r "/proc/$p/cmdline" ]; then a=$(tr '\\0' ' ' < "/proc/$p/cmdline"); else a=$(ps -ww -o args= -p "$p") || return 0; fi
case $a in *"\${1##*/}"*) return 0 ;; esac; return 1; }
while moving "$1"; do [ $i -lt 100 ] || { echo moving; exit 0; }; sleep 0.1; i=$((i + 1)); done`

async function waitForMove(g: RewindGit, dir: string): Promise<void> {
  if (!g.exec.isRemote || !(await shell(g, "waiting for a move to end", WAIT, [dir])).includes("moving")) return
  throw new CheckpointError(
    "CHECKPOINT_REFUSED",
    "nothing was changed: files of an earlier go-back are still being moved there; try again in a moment",
  )
}

async function untouched(g: RewindGit, dir: string, unsure: readonly Step[]) {
  if (unsure.length === 0) return new Set<string>()
  const files = unsure.map(({ path }) => `${dir}/${outName(path)}`)
  const perms = (await shell(g, "reading permissions", `${PERM}\nfor f; do perm "$f" || echo; done`, files)).split("\n")
  return new Set(unsure.filter(({ perm }, i) => perm !== undefined && perms[i] === perm).map(({ path }) => path))
}

const SAME = `while [ $# -gt 0 ]; do if [ -L "$1" ] || [ "$1" -ef "$2" ]; then echo y; else echo n; fi; shift 2; done`

async function stillLinked(g: RewindGit, dir: string, steps: readonly Step[], maybe: (i: number) => boolean) {
  const pairs = steps.flatMap(({ path }, i) => (maybe(i) ? [{ path, args: [path, `${dir}/in/${i}`] }] : []))
  if (pairs.length === 0) return new Set<string>()
  const args = pairs.flatMap((pair) => pair.args)
  const same = (await shell(g, "looking at files just placed", SAME, args)).split("\n")
  return new Set(pairs.filter((_, i) => same[i] === "y").map(({ path }) => path))
}

async function movesBack(g: RewindGit, dir: string, steps: readonly Step[]) {
  const [out, next, here] = await Promise.all([
    hashFiles(
      g,
      steps.map(({ path }) => `${dir}/${outName(path)}`),
    ),
    hashFiles(
      g,
      steps.map((_, i) => `${dir}/in/${i}`),
    ),
    hashFiles(
      g,
      steps.map((step) => step.path),
    ),
  ])
  const swapping = steps.filter(({ from, to }, i) => from && to && out[i] === to && next[i] === "-")
  const unswapped = await untouched(
    g,
    dir,
    swapping.filter(({ from, to }) => from === to),
  )
  for (const { path, from, to } of swapping) if (from !== to) unswapped.add(path)
  const linked = await stillLinked(g, dir, steps, (i) => {
    const { from, to } = steps[i] as Step
    return !from && next[i] === to && here[i] === to
  })
  const wasMoved = ({ path, from }: Step, i: number) => (from ? out[i] !== "-" : next[i] === "-" || linked.has(path))
  const moved = steps
    .map((step, i) => ({ ...step, here: here[i] ?? "?", was: wasMoved(step, i) }))
    .filter((step) => step.was && !unswapped.has(step.path))
  const ours = moved.filter((step) => step.to && step.here === step.to)
  const placed = new Set(ours.map((step) => step.path))
  const renamed = new Map(ours.map((step) => [oneCase(step.path), step.to]))
  const back = moved
    .filter(
      ({ path, to, here: found }) =>
        found === "-" ||
        (to ? found === to : found === "d" || behind(placed, path) || renamed.get(oneCase(path)) === found),
    )
    .map(
      ({ path, from, to, here: found }): Move => ({
        path,
        ...(to && found !== "-" ? { aside: backName(path) } : {}),
        ...(from ? { from: outName(path) } : {}),
      }),
    )
  return { moved: moved.map((step) => step.path), back }
}

async function forget(
  g: RewindGit,
  { task, after, tree }: NonNullable<Manifest["made"]>,
  asked: number | undefined,
  whole: boolean,
): Promise<void> {
  const prefix = `refs/rove/checkpoints/${task}/`
  const format = "--format=%(refname)%09%(tree)%09%(subject)"
  for (const row of (await read(g, ["for-each-ref", format, prefix])).split("\n")) {
    const [ref = "", at, subject = ""] = row.split("\t")
    const wentBack = at === tree && subject.includes(" kind=rewind ")
    const n = Number(ref.slice(prefix.length))
    if (n <= after || n === asked || !(wentBack || (whole && subject.includes(` wrote=${tree} `)))) continue
    const dropped = await g.deps.runGit(g.exec, ["update-ref", "-d", ref], { cwd: g.cwd, allowFail: true })
    if (wentBack) must(dropped, "dropping the note that it went back")
  }
}

export async function putBack(
  g: RewindGit,
  dir: string,
  { files, dirs, chmods = [], made }: Manifest,
  asked?: number,
): Promise<{ readonly left: readonly string[]; readonly kept: readonly string[] }> {
  await waitForMove(g, dir)
  await markOpen(g, dir)
  const { moved, back } = await movesBack(g, dir, files)
  const { done } = await moveAll(g, dir, back, dirs, true)
  if (chmods.length > 0) await wantPerms(g, dir, chmods)
  await relock(g, dir)
  const away = moved.filter((path) => !done.has(path))
  const still = new Set(away)
  const staged = await unstage(
    g,
    dir,
    files.map((step) => step.path).filter((path) => !still.has(path)),
  )
  const left = [...away, ...staged]
  if (made) await forget(g, made, asked, left.length === 0)
  return { left, kept: await closeUp(g, dir, files, away) }
}

export async function cutOffIn(folder: string): Promise<boolean> {
  const link = await readFile(path.join(folder, ".git"), "utf8").catch(() => "")
  const gitDir = path.resolve(folder, /^gitdir: (.+)$/m.exec(link)?.[1] ?? ".git")
  const names = await Promise.all([gitDir, folder].map((dir) => readdir(dir).catch(() => [])))
  return names.flat().some((name) => name.startsWith(NAME) || name.startsWith(`.${NAME}`))
}

export async function settleFolders(g: RewindGit, gitDir: string, asked?: number): Promise<string[]> {
  const namesIn = (dir: string) =>
    g.exec.isRemote
      ? shell(g, "looking for unfinished work", 'ls -1A -- "$1"', [dir]).then((names) => names.split("\n"))
      : g.exec.readdir(dir)
  const [inGit, inTree] = await Promise.all([namesIn(gitDir), namesIn(g.cwd)])
  const left = [
    ...inGit.filter((name) => name.startsWith(NAME)).map((name) => `${gitDir}/${name}`),
    ...inTree.filter((name) => name.startsWith(`.${NAME}`)).map((name) => `${g.cwd}/${name}`),
  ].filter((dir) => !inUse(nameOf(dir)))
  const kept: string[] = []
  for (const dir of left) {
    const { done, manifest } = await readLeft(g, dir)
    if (!manifest || done) kept.push(...(await clearFolder(g, dir, manifest?.files ?? [], [])))
    else kept.push(...(await putBack(g, dir, manifest, asked)).kept)
  }
  return kept
}
