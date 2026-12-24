import { constants, closeSync, existsSync, fstatSync, lstatSync, openSync, realpathSync, statSync } from "node:fs"
import { basename, dirname, isAbsolute } from "node:path"

export class OutsideError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "OUTSIDE"
  }
}

export class UnpinnedDiskError extends OutsideError {}

export interface Held {
  readonly at: string
  close(): void
}

const GIT_NAME = /^(?:\.git|git~\d+)[. ]*(?::.*)?$/i
const IGNORED_IN_NAMES = /[\u200c-\u200f\u202a-\u202e\u206a-\u206f\ufeff]/g

export const namesGit = (path: string): boolean =>
  path.split(/[\\/]/).some((part) => GIT_NAME.test(part.replace(IGNORED_IN_NAMES, "")))

const idOf = ({ dev, ino }: { dev: bigint; ino: bigint }): string => `${dev}:${ino}`

const DENIED = new Set(["EACCES", "EPERM"])

function unlessDenied<T>(read: () => T): T | null {
  try {
    return read()
  } catch (err) {
    if (DENIED.has((err as NodeJS.ErrnoException).code ?? "")) return null
    throw err
  }
}

function idAt(path: string): string | null {
  const stat = unlessDenied(() => lstatSync(path, { bigint: true, throwIfNoEntry: false }))
  return stat ? idOf(stat) : null
}

const folderId = (path: string): string => idOf(statSync(path, { bigint: true }))

const isGitFolder = (at: string): boolean =>
  idAt(`${at}/HEAD`) !== null &&
  (existsSync(`${at}/commondir`) || (existsSync(`${at}/objects`) && existsSync(`${at}/refs`)))

const heldFds = new Map<string, Set<number>>()

export const heldFd = (folder: string): number | undefined =>
  process.platform === "darwin" ? heldFds.get(folder)?.values().next().value : undefined

export function holdFolder(path: string): Held {
  if (process.platform === "win32") return { at: path, close: () => {} }
  const fd = openSync(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW)
  try {
    const stat = fstatSync(fd, { bigint: true })
    const at = process.platform === "darwin" ? `/.vol/${stat.dev}/${stat.ino}` : `/proc/self/fd/${fd}`
    if (!existsSync(at) || folderId(at) !== idOf(stat))
      throw new UnpinnedDiskError(`${path} is on a disk where Rove cannot make sure a file stays in its folder`)
    const fds = heldFds.get(at) ?? new Set()
    heldFds.set(at, fds.add(fd))
    const close = () => {
      fds.delete(fd)
      if (fds.size === 0) heldFds.delete(at)
      closeSync(fd)
    }
    return { at, close }
  } catch (err) {
    closeSync(fd)
    throw err
  }
}

function refuseOutside(at: string, root: string, shown: string): void {
  let here = at
  let below = ""
  for (;;) {
    const id = unlessDenied(() => folderId(here))
    if (id === null || id === below) throw new OutsideError(`${shown} leads outside its folder`)
    if (isGitFolder(here) || id === idAt(`${here}/../.git`))
      throw new OutsideError(`${shown} is in a git folder, which is off limits`)
    if (id === root) return
    below = id
    here += "/.."
  }
}

export function enterFolder(root: string, folder: string, shown = folder): Held {
  if (!isAbsolute(folder) || folder.includes("\0") || folder.split(/[\\/]/).includes(".."))
    throw new OutsideError(`${shown} must be an absolute path without ..`)
  const held = holdFolder(realpathSync(folder))
  try {
    refuseOutside(held.at, folderId(realpathSync(root)), shown)
    return held
  } catch (err) {
    held.close()
    throw err
  }
}

export interface Entry extends Held {
  readonly real: string
}

export function enter(root: string, real: string, shown = real): Entry {
  const held = enterFolder(root, dirname(real), shown)
  const at = `${held.at}/${basename(real)}`
  const id = idAt(at)
  if (!namesGit(basename(real)) && (id === null || id !== idAt(`${held.at}/.git`))) return { ...held, at, real }
  held.close()
  throw new OutsideError(`${shown} is in a git folder, which is off limits`)
}
