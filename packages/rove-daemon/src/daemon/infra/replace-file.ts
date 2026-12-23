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
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { createRequire } from "node:module"
import { basename, dirname, extname, join } from "node:path"

const LEFTOVER = /^\.rove-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.tmp$/
const LEFTOVER_AFTER_MS = 3600_000
const TAKEN = "old"
const NOTE = "save.json"
const OWN = new Set([".gitignore", "next", NOTE, TAKEN])
const NAME_MAX_BYTES = 200

type Swap = (a: string, b: string) => boolean

let loaded: Swap | null | undefined

function loadSwap(): Swap | null {
  if (!process.versions.bun) return null
  const named = (path: string) => Buffer.from(`${path}\0`)
  try {
    const { dlopen } = createRequire(import.meta.url)("bun:ffi") as typeof import("bun:ffi")
    if (process.platform === "darwin") {
      const { symbols } = dlopen("libSystem.B.dylib", { renamex_np: { args: ["ptr", "ptr", "u32"], returns: "i32" } })
      return (a, b) => symbols.renamex_np(named(a), named(b), 2) === 0
    }
    if (process.platform === "linux") {
      const args = ["i32", "ptr", "i32", "ptr", "u32"] as const
      const { symbols } = dlopen("libc.so.6", { renameat2: { args, returns: "i32" } })
      return (a, b) => symbols.renameat2(-100, named(a), -100, named(b), 2) === 0
    }
  } catch {}
  return null
}

export function swap(a: string, b: string): boolean {
  if (loaded === undefined) loaded = loadSwap()
  return loaded?.(a, b) === true
}

export const namesGit = (path: string): boolean => path.split(/[\\/]/).some((part) => /^\.git[. ]*$/i.test(part))

const codeOf = (err: unknown) => (err as NodeJS.ErrnoException).code

export interface Versions {
  readonly base: string
  readonly mine: string
  readonly of: (path: string) => string | null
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

function finishLeftover(room: string, folder: string, of: Versions["of"]): void {
  const names = readdirSync(room)
  if (names.some((name) => !OWN.has(name))) return
  if (names.includes(TAKEN)) {
    const note = noteOf(room)
    if (!note) return
    const taken = join(room, TAKEN)
    const path = join(folder, note.name)
    const rev = of(taken)
    if (rev === note.mine || (rev === note.base && existsSync(path))) rmSync(taken)
    else handBack(taken, path)
  }
  closeRoom(room)
}

function clearLeftovers(folder: string, of: Versions["of"]): void {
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
      if (stat.isFile()) rmSync(path)
      else if (stat.isDirectory()) finishLeftover(path, folder, of)
    } catch {}
  }
}

export function openRoom(folder: string, of: Versions["of"]): string {
  clearLeftovers(folder, of)
  const room = join(folder, `.rove-${randomUUID()}.tmp`)
  mkdirSync(room, { mode: 0o700 })
  writeFileSync(join(room, ".gitignore"), "*\n")
  return room
}

export function closeRoom(room: string): void {
  if (!existsSync(join(room, TAKEN))) rmSync(room, { recursive: true, force: true })
}

export function placeNew(from: string, path: string): boolean {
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
  renameSync(from, kept)
  return kept
}

export interface Replaced {
  readonly done: boolean
  readonly kept?: string
}

function handBack(taken: string, path: string): Replaced {
  try {
    if (placeNew(taken, path)) {
      rmSync(taken)
      return { done: false }
    }
  } catch {}
  return { done: false, kept: keepBeside(taken, path) }
}

function putBack(taken: string, path: string, { mine, of }: Versions): Replaced {
  if (!swap(taken, path)) return handBack(taken, path)
  if (of(taken) !== mine)
    return swap(taken, path) ? { done: false, kept: keepBeside(taken, path) } : handBack(taken, path)
  rmSync(taken)
  return { done: false }
}

export function replaceFile(room: string, next: string, path: string, versions: Versions): Replaced {
  const { base, mine, of } = versions
  const old = join(room, TAKEN)
  writeFileSync(join(room, NOTE), JSON.stringify({ name: basename(path), base, mine }), { mode: 0o600 })
  renameSync(next, old)
  if (swap(old, path)) {
    if (of(old) !== base) return putBack(old, path, versions)
    rmSync(old)
    return { done: true }
  }
  renameSync(old, next)
  try {
    renameSync(path, old)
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
  rmSync(old)
  return { done }
}
