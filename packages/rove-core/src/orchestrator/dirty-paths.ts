import { parsePorcelainRows } from "@sma1lboy/rove-core/lib/git-parsers.ts"

export function parseDirtyPaths(stdout: string): string[] {
  return parsePorcelainRows(stdout)
    .filter((row) => (row.x + row.y).trim().length > 0)
    .map((row) => row.path)
    .filter((p) => p.length > 0)
}

export function isDirtyOutput(stdout: string): boolean {
  return parseDirtyPaths(stdout).length > 0
}
