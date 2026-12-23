import { lstatSync, readlinkSync, realpathSync } from "node:fs"
import { basename, dirname, isAbsolute, join, sep } from "node:path"

const MAX_LINKS = 40

export const isMissing = (err: unknown): boolean => {
  const code = (err as NodeJS.ErrnoException).code
  return code === "ENOENT" || code === "ENOTDIR"
}

export interface RealFile {
  readonly path: string
  readonly found: "file" | "nothing" | "dead-link"
}

export function realFile(asked: string): RealFile {
  let path = asked
  for (let links = 0; links <= MAX_LINKS; links++) {
    const nothing = links === 0 ? "nothing" : "dead-link"
    let folder: string
    try {
      folder = realpathSync(dirname(path))
    } catch (err) {
      if (links > 0 && isMissing(err)) return { path, found: nothing }
      throw err
    }
    path = join(folder, basename(path))
    try {
      if (!lstatSync(path).isSymbolicLink()) return { path, found: "file" }
      const target = readlinkSync(path)
      path = isAbsolute(target) ? target : `${folder}${sep}${target}`
    } catch (err) {
      if (isMissing(err)) return { path, found: nothing }
      throw err
    }
  }
  return { path: realpathSync(asked), found: "file" }
}
