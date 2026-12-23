import { randomUUID } from "node:crypto"
import {
  constants,
  copyFileSync,
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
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

const codeOf = (err: unknown) => (err as NodeJS.ErrnoException).code

function clearLeftovers(folder: string): void {
  try {
    for (const name of readdirSync(folder)) {
      if (!LEFTOVER.test(name)) continue
      const path = join(folder, name)
      if (Date.now() - lstatSync(path).mtimeMs > LEFTOVER_AFTER_MS) closeRoom(path)
    }
  } catch {}
}

export function openRoom(folder: string): string {
  clearLeftovers(folder)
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
  const ending = extname(path)
  const kept = join(dirname(path), `${basename(path, ending)}.rove-${randomUUID().slice(0, 8)}${ending}`)
  renameSync(from, kept)
  return kept
}

export interface Versions {
  readonly base: string
  readonly mine: string
  readonly of: (path: string) => string | null
}

export type Replaced = { readonly done: true } | { readonly done: false; readonly kept?: string }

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
  const { base, of } = versions
  const old = join(room, TAKEN)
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
  rmSync(old)
  return { done }
}
