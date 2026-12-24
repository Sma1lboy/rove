import fs from "node:fs/promises"
import path from "node:path"
import type { ExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { READ_ONLY_GIT_ENV } from "@sma1lboy/rove-core/lib/node/process/git-env.ts"
import {
  DEFAULT_CLONE_DIRS,
  DEPENDENCY_DIRS,
  isCloneIgnoredEnabled,
  resolveCloneDirs,
} from "../../state/repos/worktree-clone.ts"

export interface CloneIgnoredDeps {
  readonly platform: NodeJS.Platform
  statDev(p: string): Promise<number>
  isApfs(p: string): Promise<boolean>
  clone(source: string, target: string): Promise<void>
  log(message: string): void
}

export const CLONEFILEAT_PERL =
  'my $r = syscall(462, -2, $ARGV[0], -2, $ARGV[1], 0); if ($r != 0) { print STDERR "clonefileat: $!\\n"; exit 1 }'

export function defaultCloneDeps(exec: ExecHost): CloneIgnoredDeps {
  return {
    platform: process.platform,
    statDev: async (p) => (await fs.stat(p)).dev,
    isApfs: async (p) => {
      const r = await exec.run(["/bin/df", "-T", "apfs", p])
      return r.exitCode === 0 && r.stdout.trim().split("\n").length > 1
    },
    clone: async (source, target) => {
      const r = await exec.run(["/usr/bin/perl", "-e", CLONEFILEAT_PERL, source, target])
      if (r.exitCode !== 0) throw new Error(r.stderr.trim() || `perl exited ${r.exitCode}`)
    },
    log: (message) => console.error(`[rove] ${message}`),
  }
}

async function discoverIgnoredDirs(exec: ExecHost, repo: string, names: ReadonlySet<string>): Promise<string[]> {
  const r = await exec.run(["git", "ls-files", "--others", "--ignored", "--exclude-standard", "--directory", "-z"], {
    cwd: repo,
    env: READ_ONLY_GIT_ENV,
  })
  if (r.exitCode !== 0) return []
  return r.stdout
    .split("\0")
    .filter((entry) => entry.endsWith("/"))
    .map((entry) => entry.slice(0, -1))
    .filter((rel) => names.has(path.posix.basename(rel)))
}

async function isRealDirectory(p: string): Promise<boolean> {
  try {
    return (await fs.lstat(p)).isDirectory()
  } catch {
    return false
  }
}

async function exists(p: string): Promise<boolean> {
  try {
    await fs.lstat(p)
    return true
  } catch {
    return false
  }
}

function cloneDirNames(exec: ExecHost, worktreePath: string, deps: CloneIgnoredDeps): readonly string[] {
  if (exec.isRemote || deps.platform !== "darwin" || !isCloneIgnoredEnabled()) return []
  return resolveCloneDirs(worktreePath)
}

export function regenerableDirNames(exec: ExecHost, worktreePath: string, deps: CloneIgnoredDeps): readonly string[] {
  return cloneDirNames(exec, worktreePath, deps).filter((name) => DEFAULT_CLONE_DIRS.includes(name))
}

export async function cloneIgnoredDirs(
  exec: ExecHost,
  repo: string,
  worktreePath: string,
  deps: CloneIgnoredDeps = defaultCloneDeps(exec),
): Promise<readonly string[]> {
  try {
    const names = new Set(cloneDirNames(exec, worktreePath, deps))
    if (names.size === 0) return []

    const apfsByDev = new Map<number, boolean>()
    const todo: { rel: string; source: string; target: string }[] = []
    for (const rel of await discoverIgnoredDirs(exec, repo, names)) {
      const source = path.join(repo, rel)
      const target = path.join(worktreePath, rel)
      const targetParent = path.dirname(target)
      if (!(await isRealDirectory(source)) || (await exists(target)) || !(await isRealDirectory(targetParent))) continue

      const dev = await deps.statDev(source)
      if (dev !== (await deps.statDev(targetParent))) continue
      let apfs = apfsByDev.get(dev)
      if (apfs === undefined) {
        apfs = await deps.isApfs(source)
        apfsByDev.set(dev, apfs)
      }
      if (apfs) todo.push({ rel, source, target })
    }

    const results = await Promise.all(
      todo.map(async ({ rel, source, target }) => {
        try {
          await deps.clone(source, target)
          return rel
        } catch (err) {
          deps.log(
            `clone of ignored dir ${rel} into ${worktreePath} failed: ${err instanceof Error ? err.message : err}`,
          )
          return null
        }
      }),
    )
    return results.filter((rel) => rel !== null)
  } catch (err) {
    deps.log(`cloning ignored dirs into ${worktreePath} failed: ${err instanceof Error ? err.message : err}`)
    return []
  }
}

export async function copyDependencyDirs(exec: ExecHost, repo: string, checkout: string): Promise<void> {
  if (!isCloneIgnoredEnabled()) return
  const names = new Set(resolveCloneDirs(checkout, DEPENDENCY_DIRS))
  const flags = process.platform === "darwin" ? ["-c", "-R", "-P"] : ["--reflink=auto", "-a"]
  for (const rel of await discoverIgnoredDirs(exec, repo, names)) {
    const source = path.join(repo, rel)
    const target = path.join(checkout, rel)
    if (!(await isRealDirectory(source)) || (await exists(target)) || !(await isRealDirectory(path.dirname(target)))) {
      continue
    }
    const r = await exec.run(["cp", ...flags, source, target])
    if (r.exitCode === 0) continue
    console.error(`[rove] left ${rel} out of the LayerFS import: ${r.stderr.trim().slice(0, 500)}`)
    await fs.rm(target, { recursive: true, force: true })
  }
}
