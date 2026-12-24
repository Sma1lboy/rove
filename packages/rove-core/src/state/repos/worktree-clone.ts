import { readFirstNonEmptyRepoFile } from "@sma1lboy/rove-core/lib/node/repo-config-file.ts"
import { loadStateFile } from "@sma1lboy/rove-core/state/store.ts"

export const WORKTREE_CLONE_IGNORED_KEY = "worktree.cloneIgnored"

export const DEFAULT_CLONE_DIRS: readonly string[] = ["node_modules", ".venv", "target", ".build"]

export function isCloneIgnoredEnabled(): boolean {
  return loadStateFile()[WORKTREE_CLONE_IGNORED_KEY] !== false
}

export function parseCloneDirs(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/#.*$/, "").trim())
    .filter((e) => e.length > 0 && e !== "." && e !== ".." && !/[/\\]/.test(e) && !e.startsWith("-"))
}

export function resolveCloneDirs(worktreePath: string): readonly string[] {
  const file = readFirstNonEmptyRepoFile(worktreePath, "clone-dirs")
  return file === undefined ? DEFAULT_CLONE_DIRS : parseCloneDirs(file)
}
