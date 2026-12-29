export type FileGroup = "source" | "tests" | "config" | "docs" | "generated"

const GROUP_ORDER: readonly FileGroup[] = ["source", "tests", "config", "docs", "generated"]

const LOCKFILES =
  /(^|\/)(bun\.lockb?|package-lock\.json|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock|poetry\.lock|uv\.lock|Gemfile\.lock|go\.sum|composer\.lock)$/
const GENERATED =
  /(^|\/)(dist|build|generated|__generated__|\.next)\/|\.min\.(js|css)$|\.snap$|\.generated\.|\.pb\.go$|\.map$/
const TESTS = /(^|\/)(tests?|__tests__|spec|e2e)\/|\.(test|spec)\.[cm]?[jt]sx?$|_test\.(go|py)$|(^|\/)test_[^/]+\.py$/
const DOCS = /\.(md|mdx|rst|txt)$|(^|\/)docs\//i
const CONFIG =
  /(^|\/)(\.[\w.-]+rc(\.\w+)?|[\w.-]*\.config\.[cm]?[jt]s|tsconfig[\w.-]*\.json|package\.json|biome\.json|Dockerfile|Makefile)$|\.(ya?ml|toml|ini|env)$|(^|\/)\.(github|changeset|vscode)\//

export function groupOf(path: string): FileGroup {
  if (LOCKFILES.test(path) || GENERATED.test(path)) return "generated"
  if (TESTS.test(path)) return "tests"
  if (DOCS.test(path)) return "docs"
  if (CONFIG.test(path)) return "config"
  return "source"
}

export const foldedByDefault = (path: string): boolean => groupOf(path) === "generated"

export function orderByGroup<R extends { kind: string; path: string | null }>(rows: readonly R[]): R[] {
  const files: R[][] = []
  for (const row of rows) {
    if (row.kind === "file" || files.length === 0) files.push([])
    files[files.length - 1]?.push(row)
  }
  const rank = (file: R[]) => GROUP_ORDER.indexOf(groupOf(file[0]?.path ?? ""))
  return files
    .map((file, i) => ({ file, i }))
    .sort((a, b) => rank(a.file) - rank(b.file) || a.i - b.i)
    .flatMap(({ file }) => file)
}
