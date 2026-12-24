import { readdir, stat } from "node:fs/promises"
import { isAbsolute, join, normalize, resolve } from "node:path"
import { homeDir } from "../env.ts"
import type { ExecHost } from "../exec/exec-host.ts"
import { execHostForWorktreePath } from "../exec/resolve.ts"
import { ApiError } from "../lib/pure/api-error.ts"

const MAX_ENTRIES = 5_000
const own = (name: string) => name.startsWith(".rove-rewind-")

export function filePath(worktreePath: string, typed: string): string {
  if (isAbsolute(typed) && typed.split(/[\\/]/).includes(".."))
    throw new ApiError(`${typed}: an absolute path cannot contain ..`, "BAD_ARGS")
  return resolve(worktreePath, typed)
}

async function homeOn(exec: ExecHost): Promise<string> {
  if (!exec.isRemote) return homeDir()
  const { exitCode, stdout } = await exec.run(["printenv", "HOME"])
  const home = stdout.trim()
  if (exitCode !== 0 || !home) throw new ApiError("cannot find the home folder on that computer", "NOT_FOUND")
  return home
}

export async function folderPath(exec: ExecHost, worktreePath: string, typed: string): Promise<string> {
  const path = /^~(?=\/|$)/.test(typed) ? (await homeOn(exec)) + typed.slice(1) : typed
  const full = normalize(isAbsolute(path) ? path : join(worktreePath, path))
  return full.length > 1 ? full.replace(/[\\/]+$/, "") || "/" : full
}

function unreadable(dir: string, err: unknown): ApiError {
  const code = (err as NodeJS.ErrnoException | null)?.code
  if (code === "EACCES" || code === "EPERM") return new ApiError(`Rove is not allowed to read ${dir}`, "NOT_ALLOWED")
  return new ApiError(`${dir} is not a folder`, "NOT_FOUND")
}

export async function existingFolder(worktreePath: string, typed: string): Promise<string> {
  const exec = execHostForWorktreePath(worktreePath)
  const dir = await folderPath(exec, worktreePath, typed)
  if (exec.isRemote) return dir
  const found = await stat(dir).catch((err: unknown) => {
    throw unreadable(dir, err)
  })
  if (!found.isDirectory()) throw unreadable(dir, null)
  return dir
}

export async function listFolder(
  worktreePath: string,
  typed: string,
  followLinks = true,
): Promise<{ readonly dir: string; readonly files: readonly string[] }> {
  const exec = execHostForWorktreePath(worktreePath)
  const dir = await folderPath(exec, worktreePath, typed)
  if (exec.isRemote) {
    const listed = await exec.run(["ls", followLinks ? "-1ApL" : "-1Ap", dir])
    if (listed.exitCode !== 0 && !listed.stdout) throw unreadable(dir, null)
    return {
      dir,
      files: listed.stdout
        .split("\n")
        .filter((name) => name && !own(name))
        .slice(0, MAX_ENTRIES),
    }
  }
  const entries = await readdir(dir, { withFileTypes: true }).catch((err: unknown) => {
    throw unreadable(dir, err)
  })
  const files = await Promise.all(
    entries
      .filter((entry) => !own(entry.name))
      .slice(0, MAX_ENTRIES)
      .map(async (entry) => {
        const folder =
          followLinks && entry.isSymbolicLink()
            ? await stat(join(dir, entry.name)).then(
                (s) => s.isDirectory(),
                () => false,
              )
            : entry.isDirectory()
        return folder ? `${entry.name}/` : entry.name
      }),
  )
  return { dir, files: files.sort((a, b) => a.localeCompare(b)) }
}
