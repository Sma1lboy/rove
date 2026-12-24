import { randomUUID } from "node:crypto"
import {
  constants,
  copyFileSync,
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  rmdirSync,
  writeFileSync,
} from "node:fs"
import { basename, dirname, extname, join } from "node:path"
import { change, isHeld, move, rename } from "./held-change.ts"
import { type Held, holdFolder, namesGit } from "./held-folder.ts"

const LEFTOVER = /^\.rove-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.tmp$/
const LEFTOVER_AFTER_MS = 3600_000
const TAKEN = "old"
const NOTE = "save.json"
const IGNORE = ".gitignore"
export const NEXT = "next"
const OWN = new Set([IGNORE, NEXT, NOTE, TAKEN])
const NAME_MAX_BYTES = 200

export const swap = (a: string, b: string): boolean => rename(a, b, "swap")

const codeOf = (err: unknown) => (err as NodeJS.ErrnoException).code

export interface Versions {
  readonly base: string
  readonly mine: string
  readonly of: (path: string) => string | null
}

export interface Room extends Held {
  readonly path: string
}

function enterRoom(path: string, pinned: boolean): Room {
  return { path, ...(pinned ? holdFolder(path) : { at: path, close: () => {} }) }
}

function noteOf(room: string): { readonly name: string; readonly base: string; readonly mine: string } | null {
  const path = join(room, NOTE)
  if (!lstatSync(path).isFile() || !lstatSync(join(room, TAKEN)).isFile()) return null
  const { name, base, mine } = JSON.parse(readFileSync(path, "utf8")) ?? {}
  if (typeof name !== "string" || typeof base !== "string" || typeof mine !== "string") return null
  return name === "" || name === "." || name === ".." || /[\\/\0]/.test(name) || namesGit(name)
    ? null
    : { name, base, mine }
}

function finishLeftover(room: string, folder: string, of: Versions["of"]): boolean {
  const names = readdirSync(room)
  if (names.some((name) => !OWN.has(name))) return false
  if (names.includes(TAKEN)) {
    const note = noteOf(room)
    if (!note) return false
    const taken = join(room, TAKEN)
    const path = join(folder, note.name)
    const rev = of(taken)
    if (rev === note.mine || (rev === note.base && existsSync(path))) change(taken, (at) => rmSync(at))
    else handBack(taken, path)
  }
  return true
}

function clearLeftovers(folder: string, of: Versions["of"], pinned: boolean): void {
  let names: string[] = []
  try {
    names = readdirSync(folder)
  } catch {}
  for (const name of names) {
    if (!LEFTOVER.test(name)) continue
    const path = join(folder, name)
    try {
      const stat = lstatSync(path)
      if (Date.now() - stat.mtimeMs <= LEFTOVER_AFTER_MS) continue
      if (stat.isFile()) change(path, (at) => rmSync(at))
      if (!stat.isDirectory()) continue
      const room = enterRoom(path, pinned)
      let finished = false
      try {
        finished = finishLeftover(room.at, folder, of)
      } finally {
        if (finished) closeRoom(room)
        else room.close()
      }
    } catch {}
  }
}

export function openRoom(folder: string, of: Versions["of"], pinned = false): Room {
  clearLeftovers(folder, of, pinned)
  const path = join(folder, `.rove-${randomUUID()}.tmp`)
  change(path, (at) => mkdirSync(at, { mode: 0o700 }))
  const room = enterRoom(path, pinned)
  change(join(room.at, IGNORE), (at) => writeFileSync(at, "*\n", { flag: "wx" }))
  return room
}

export function closeRoom(room: Room): void {
  try {
    if (existsSync(join(room.at, TAKEN))) return
    for (const name of [IGNORE, NEXT, NOTE]) change(join(room.at, name), (at) => rmSync(at, { force: true }))
    change(room.path, (at) => rmdirSync(at))
  } catch {
  } finally {
    room.close()
  }
}

export function placeNew(from: string, path: string): boolean {
  if (rename(from, path, "new")) return true
  if (isHeld(path)) {
    if (existsSync(path)) return false
    throw new Error(`${basename(path)} could not be created`)
  }
  try {
    linkSync(from, path)
    return true
  } catch (err) {
    if (codeOf(err) === "EEXIST") return false
  }
  try {
    copyFileSync(from, path, constants.COPYFILE_EXCL)
    return true
  } catch (err) {
    if (codeOf(err) === "EEXIST") return false
    throw err
  }
}

function keepBeside(from: string, path: string): string {
  const name = basename(path)
  const long = Buffer.byteLength(name) > NAME_MAX_BYTES
  const ending = long ? "" : extname(name)
  const stem = long ? name.slice(0, NAME_MAX_BYTES / 4) : basename(name, ending)
  const kept = join(dirname(path), `${stem}.rove-${randomUUID().slice(0, 8)}${ending}`)
  move(from, kept)
  return kept
}

export interface Replaced {
  readonly done: boolean
  readonly kept?: string
}

function handBack(taken: string, path: string): Replaced {
  try {
    if (placeNew(taken, path)) {
      change(taken, (at) => rmSync(at, { force: true }))
      return { done: false }
    }
  } catch {}
  return { done: false, kept: keepBeside(taken, path) }
}

function putBack(taken: string, path: string, { mine, of }: Versions): Replaced {
  if (!swap(taken, path)) return handBack(taken, path)
  if (of(taken) !== mine)
    return swap(taken, path) ? { done: false, kept: keepBeside(taken, path) } : handBack(taken, path)
  change(taken, (at) => rmSync(at))
  return { done: false }
}

export function replaceFile(room: Room, path: string, versions: Versions): Replaced {
  const { base, mine, of } = versions
  const next = join(room.at, NEXT)
  const old = join(room.at, TAKEN)
  const note = JSON.stringify({ name: basename(path), base, mine })
  change(join(room.at, NOTE), (at) => writeFileSync(at, note, { flag: "wx", mode: 0o600 }))
  move(next, old)
  if (swap(old, path)) {
    if (of(old) !== base) return putBack(old, path, versions)
    change(old, (at) => rmSync(at))
    return { done: true }
  }
  move(old, next)
  try {
    move(path, old)
  } catch (err) {
    if (codeOf(err) === "ENOENT") return { done: false }
    throw err
  }
  if (of(old) !== base) return handBack(old, path)
  let done: boolean
  try {
    done = placeNew(next, path)
  } catch (err) {
    const back = handBack(old, path)
    if (back.kept) return back
    throw err
  }
  if (!done) return { done, kept: keepBeside(old, path) }
  change(old, (at) => rmSync(at))
  return { done }
}
