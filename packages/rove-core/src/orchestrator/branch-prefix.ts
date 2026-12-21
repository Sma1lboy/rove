import { readFirstNonEmptyRepoFile } from "@sma1lboy/rove-core/lib/node/repo-config-file.ts"
import { deriveConventionBranch, inferBranchStyle } from "./branch-style.ts"

export const BRANCH_PREFIX_FILENAME = "branch-prefix"

export function parseBranchPrefix(text: string): string | undefined {
  const line = text
    .split(/\r?\n/)
    .map((l) => l.replace(/#.*$/, "").trim())
    .find((l) => l.length > 0)
  if (line === undefined) return undefined
  if (!/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(line)) return undefined
  if (/\.\.|\/\/|\/\.|\.lock\/|\.lock$/.test(line)) return undefined
  return line
}

export function readBranchPrefix(repoRoot: string): string | undefined {
  if (!repoRoot) return undefined
  const text = readFirstNonEmptyRepoFile(repoRoot, BRANCH_PREFIX_FILENAME)
  return text === undefined ? undefined : parseBranchPrefix(text)
}

export function stripBranchPrefix(prefix: string | undefined, name: string): string {
  return prefix && name.startsWith(prefix) && name.length > prefix.length ? name.slice(prefix.length) : name
}

export function deriveRepoBranch(repoRoot: string, title: string, names: readonly string[], taskId: string): string {
  const prefix = readBranchPrefix(repoRoot)
  const style = inferBranchStyle(names.map((n) => stripBranchPrefix(prefix, n)))
  return `${prefix ?? ""}${deriveConventionBranch(title, style, taskId)}`
}
