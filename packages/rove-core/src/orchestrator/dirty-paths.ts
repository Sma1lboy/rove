import { parsePorcelainRows } from "@sma1lboy/rove-core/lib/pure/git-parsers.ts"

export function parseDirtyPaths(stdout: string): string[] {
  return parsePorcelainRows(stdout)
    .filter((row) => (row.x + row.y).trim().length > 0)
    .map((row) => row.path)
    .filter((p) => p.length > 0)
}

export function splitIgnored(stdout: string): { dirty: string[]; ignored: string[] } {
  const dirty: string[] = []
  const ignored: string[] = []
  for (const row of parsePorcelainRows(stdout)) (row.x === "!" ? ignored : dirty).push(row.path)
  return { dirty, ignored }
}

export function isDirtyOutput(stdout: string): boolean {
  return parseDirtyPaths(stdout).length > 0
}
