import { existsSync } from "node:fs"
import { dirname, join } from "node:path"
import { isGitFolder, namesGit } from "@sma1lboy/rove-daemon/daemon/infra/held-folder.ts"
import type { ExecHost } from "../../exec/exec-host.ts"

const FOLDERS_PER_CALL = 200
const IS_GIT = [
  "n=0; for d; do n=$((n+1))",
  'if { [ -e "$d/HEAD" ] || [ -L "$d/HEAD" ]; } && { [ -e "$d/commondir" ] || { [ -e "$d/objects" ] && [ -e "$d/refs" ]; }; }; then echo $n; fi',
  "done",
].join("; ")

async function gitFoldersOf(exec: ExecHost, folders: readonly string[]): Promise<ReadonlySet<string>> {
  if (!exec.isRemote) return new Set(folders.filter((folder) => existsSync(`${folder}/.`) && isGitFolder(folder)))
  const found = new Set<string>()
  for (let i = 0; i < folders.length; i += FOLDERS_PER_CALL) {
    const asked = folders.slice(i, i + FOLDERS_PER_CALL)
    const { exitCode, stdout } = await exec.run(["sh", "-c", IS_GIT, "sh", ...asked])
    if (exitCode !== 0) throw new Error("cannot look for git folders on that computer")
    for (const line of stdout.split("\n").filter(Boolean)) found.add(asked[Number(line) - 1] as string)
  }
  return found
}

function upFrom(path: string): string[] {
  const parent = dirname(path)
  return parent === path ? [path] : [path, ...upFrom(parent)]
}

export const inGitFolder = async (exec: ExecHost, real: string): Promise<boolean> =>
  namesGit(real) || (await gitFoldersOf(exec, upFrom(real))).size > 0

export async function outsideGit<T>(
  exec: ExecHost,
  dir: string,
  rows: readonly T[],
  pathOf: (row: T) => string,
): Promise<readonly T[]> {
  const above = (row: T) => upFrom(dirname(pathOf(row)))
  const folders = [...new Set(rows.flatMap(above))]
  const git = await gitFoldersOf(
    exec,
    folders.map((folder) => join(dir, folder)),
  )
  return git.size === 0 ? rows : rows.filter((row) => !above(row).some((folder) => git.has(join(dir, folder))))
}
