import {
  chmodSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readlinkSync,
  renameSync,
  rmSync,
  rmdirSync,
  symlinkSync,
  unlinkSync,
} from "node:fs"
import { dirname, join } from "node:path"
import type { ExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { placeNew, swap } from "@sma1lboy/rove-daemon/daemon/infra/replace-file.ts"
import { chunks, must } from "./git-read.ts"

export interface Move {
  readonly path: string
  readonly aside?: string
  readonly from?: string
}

export interface Moved {
  readonly done: readonly Move[]
  readonly blocked: readonly string[]
}

const look = (file: string) => lstatSync(file, { throwIfNoEntry: false })

function underPlainFolders(root: string, rel: string): boolean {
  let dir = root
  for (const part of rel.split("/").slice(0, -1)) {
    dir = join(dir, part)
    const found = look(dir)
    if (!found) return true
    if (!found.isDirectory()) return false
  }
  return true
}

function putNew(from: string, to: string): void {
  const source = lstatSync(from)
  if (source.isSymbolicLink()) {
    symlinkSync(readlinkSync(from), to)
    return
  }
  if (!placeNew(from, to)) throw new Error("something is there already")
  if (look(to)?.ino !== source.ino) chmodSync(to, source.mode & 0o7777)
}

function attempt(work: () => void): boolean {
  try {
    work()
    return true
  } catch {
    return false
  }
}

function clearEmptyFolders(dir: string): void {
  if (!look(dir)?.isDirectory()) return
  const inside = readdirSync(dir, { recursive: true, withFileTypes: true })
  if (!inside.every((entry) => entry.isDirectory())) return
  const folders = inside.map((entry) => join(entry.parentPath, entry.name)).sort((a, b) => b.length - a.length)
  for (const folder of [...folders, dir]) rmdirSync(folder)
}

function placed(root: string, rel: string, from: string): boolean {
  const to = join(root, rel)
  return attempt(() => {
    mkdirSync(dirname(to), { recursive: true })
    clearEmptyFolders(to)
    const { ino } = lstatSync(from)
    putNew(from, to)
    if (underPlainFolders(root, rel)) return rmSync(from, { force: true })
    if (look(to)?.ino === ino) {
      if (look(from)) unlinkSync(to)
      else renameSync(to, from)
    }
    throw new Error("a folder above it became a link")
  })
}

function exchanged(to: string, from: string, kept: string): boolean {
  if (!attempt(() => renameSync(from, kept))) return false
  if (swap(kept, to)) {
    if (!look(kept)?.isDirectory()) return true
    swap(kept, to)
  }
  renameSync(kept, from)
  return false
}

function moveOne(root: string, work: string, { path: rel, aside, from }: Move): boolean {
  const to = join(root, rel)
  const kept = aside && join(work, aside)
  if (!underPlainFolders(root, rel)) return false
  if (kept) {
    const now = look(to)
    if (!now || now.isDirectory()) return false
    mkdirSync(dirname(kept), { recursive: true })
    if (from && exchanged(to, join(work, from), kept)) return true
    if (!attempt(() => renameSync(to, kept))) return false
  }
  if (from) {
    if (placed(root, rel, join(work, from))) return true
    if (kept) placed(root, rel, kept)
    return false
  }
  for (let dir = dirname(rel); dir !== "."; dir = dirname(dir)) if (!attempt(() => rmdirSync(join(root, dir)))) break
  return true
}

export const PLAIN = `plain() { d=; r=$1; while :; do case $r in */*) d=$d\${r%%/*}; r=\${r#*/}
[ -L "$d" ] && return 1; [ -e "$d" ] || return 0; [ -d "$d" ] || return 1; d=$d/ ;; *) return 0 ;; esac; done; }`
const REMOTE = `root=$1 work=$2 all=$3; shift 3; cd "$root" || exit 9; echo $$ > "$work/mover" || exit 9
${PLAIN}
free() { [ ! -e "$1" ] && [ ! -L "$1" ]; }
perm() { stat -c %a "$1" 2>/dev/null || stat -f %Lp "$1"; }
put() { if [ -L "$1" ]; then free "$2" && ln -s -- "$(readlink "$1")" "$2"; return; fi
[ -d "$2" ] && return 1; ln "$1" "$2" 2>/dev/null && return 0
free "$2" && (umask 077; set -C; cat < "$1" > "$2") 2>/dev/null && chmod "$(perm "$1")" "$2"; }
above() { case $1 in */*) mkdir -p -- "\${1%/*}" ;; esac; }
clear() { [ -d "$1" ] && [ ! -L "$1" ] && [ -z "$(find "$1" ! -type d | head -n 1)" ] && find "$1" -depth -type d -exec rmdir {} \\;; }
place() { above "$2" 2>/dev/null; clear "$2"; put "$1" "$2" || return 1
if plain "$2"; then rm -f -- "$1"; else if [ "$1" -ef "$2" ]; then rm -f -- "$2"; fi; return 1; fi; }
one() { p=$1 a=$2 f=$3; plain "$p" || return 1
if [ "$a" ]; then free "./$p" && return 1; [ -d "./$p" ] && [ ! -L "./$p" ] && return 1
above "$work/$a" && mv -- "./$p" "$work/$a" || return 1; fi
if [ "$f" ]; then place "$work/$f" "./$p" && return 0
[ "$a" ] && place "$work/$a" "./$p"; return 1; fi
while :; do case $p in */*) p=\${p%/*}; rmdir -- "./$p" 2>/dev/null || break ;; *) break ;; esac; done; return 0; }
while [ $# -gt 0 ]; do [ "$all" ] || [ ! -e "$work/stop" ] || exit 9; if one "$1" "$2" "$3"; then printf y; else printf n; [ "$all" ] || exit 0; fi; shift 3; done`

async function moveThere(
  exec: ExecHost,
  root: string,
  work: string,
  moves: readonly Move[],
  all: boolean,
): Promise<Moved> {
  const done: Move[] = []
  const blocked: string[] = []
  for (const batch of chunks(moves)) {
    const args = batch.flatMap(({ path, aside = "", from = "" }) => [path, aside, from])
    const out = await exec.run(["sh", "-c", REMOTE, "sh", root, work, all ? "1" : "", ...args], { cwd: root })
    must(out, "moving files")
    batch.forEach((move, i) => {
      if (out.stdout[i] === "y") done.push(move)
      else if (out.stdout[i] === "n" || i === out.stdout.length) blocked.push(move.path)
    })
    if (blocked.length > 0 && !all) break
  }
  return { done, blocked }
}

export async function moveFiles(
  exec: ExecHost,
  root: string,
  work: string,
  moves: readonly Move[],
  all: boolean,
): Promise<Moved> {
  if (exec.isRemote) return moveThere(exec, root, work, moves, all)
  const done: Move[] = []
  const blocked: string[] = []
  for (const [i, move] of moves.entries()) {
    if (i % 50 === 49) await new Promise((resolve) => setImmediate(resolve))
    if (moveOne(root, work, move)) done.push(move)
    else {
      blocked.push(move.path)
      if (!all) break
    }
  }
  return { done, blocked }
}

export async function removeAt(exec: ExecHost, dir: string, names: readonly string[]): Promise<void> {
  if (!exec.isRemote) {
    for (const name of names) rmSync(join(dir, name), { force: true })
    return
  }
  for (const batch of chunks(names))
    await exec.run(["sh", "-c", 'cd "$1" && shift && for f; do rm -f -- "./$f"; done', "sh", dir, ...batch])
}
