import { existsSync, renameSync } from "node:fs"
import { createRequire } from "node:module"
import { basename, dirname } from "node:path"
import { heldFd } from "./held-folder.ts"

type How = "swap" | "new" | "over"

interface Calls {
  rename(from: string, to: string, how: How): boolean
  enter?(fd: number): boolean
}

const MAC = { swap: 2, new: 4, over: 0 } as const
const LINUX = { swap: 2, new: 1, over: 0 } as const
const HERE_ON_MAC = -2
const HERE_ON_LINUX = -100
const PROCESS_FOLDER = -1

let loaded: Calls | null | undefined

function load(): Calls | null {
  if (!process.versions.bun) return null
  const named = (path: string) => Buffer.from(`${path}\0`)
  const args = ["i32", "ptr", "i32", "ptr", "u32"] as const
  try {
    const { dlopen } = createRequire(import.meta.url)("bun:ffi") as typeof import("bun:ffi")
    if (process.platform === "darwin") {
      const { symbols } = dlopen("libSystem.B.dylib", {
        renameatx_np: { args, returns: "i32" },
        pthread_fchdir_np: { args: ["i32"], returns: "i32" },
      })
      const at = (path: string) => {
        const fd = heldFd(dirname(path))
        return fd === undefined ? ([HERE_ON_MAC, named(path)] as const) : ([fd, named(basename(path))] as const)
      }
      return {
        rename: (from, to, how) => symbols.renameatx_np(...at(from), ...at(to), MAC[how]) === 0,
        enter: (fd) => symbols.pthread_fchdir_np(fd) === 0,
      }
    }
    if (process.platform === "linux") {
      const { symbols } = dlopen("libc.so.6", { renameat2: { args, returns: "i32" } })
      return {
        rename: (from, to, how) =>
          symbols.renameat2(HERE_ON_LINUX, named(from), HERE_ON_LINUX, named(to), LINUX[how]) === 0,
      }
    }
  } catch {}
  return null
}

function calls(): Calls | null {
  if (loaded === undefined) loaded = load()
  return loaded
}

const heldOnMac = (path: string): number | undefined => (calls()?.enter ? heldFd(dirname(path)) : undefined)

export const isHeld = (path: string): boolean => heldOnMac(path) !== undefined

export const rename = (from: string, to: string, how: "swap" | "new"): boolean =>
  calls()?.rename(from, to, how) === true

export function move(from: string, to: string): void {
  if (!isHeld(from) && !isHeld(to)) {
    renameSync(from, to)
    return
  }
  if (calls()?.rename(from, to, "over")) return
  throw Object.assign(new Error(`${basename(from)} could not be moved`), { code: existsSync(from) ? "EIO" : "ENOENT" })
}

function leave(enter: (fd: number) => boolean): void {
  if (!enter(PROCESS_FOLDER)) throw new Error("this thread could not go back to the folder Rove runs in")
}

export function change<T>(path: string, work: (path: string) => T): T {
  const fd = heldOnMac(path)
  if (fd === undefined) return work(path)
  const enter = calls()?.enter
  if (!enter?.(fd)) throw new Error(`the folder of ${basename(path)} cannot be entered`)
  try {
    return work(`./${basename(path)}`)
  } finally {
    leave(enter)
  }
}
