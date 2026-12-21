export { parsePorcelainRows, unquoteGitPath } from "@sma1lboy/rove-daemon/daemon/worktree/git-porcelain.ts"

export interface NumstatRow {
  readonly path: string
  readonly origPath?: string
  readonly added: number | null
  readonly deleted: number | null
}

function parseCount(token: string): number | null {
  if (token === "-") return null
  const n = Number.parseInt(token, 10)
  return Number.isNaN(n) ? null : n
}

export function parseNumstatRows(raw: string): NumstatRow[] {
  const rows: NumstatRow[] = []
  const fields = raw.split("\0")
  if (fields.length > 0 && fields[fields.length - 1] === "") {
    fields.pop()
  }
  let i = 0
  while (i < fields.length) {
    const header = fields[i] as string
    const tab1 = header.indexOf("\t")
    if (tab1 < 0) {
      i++
      continue
    }
    const tab2 = header.indexOf("\t", tab1 + 1)
    if (tab2 < 0) {
      i++
      continue
    }
    const added = parseCount(header.slice(0, tab1))
    const deleted = parseCount(header.slice(tab1 + 1, tab2))
    const pathField = header.slice(tab2 + 1)
    if (pathField.length > 0) {
      rows.push({ path: pathField, added, deleted })
      i++
    } else {
      if (i + 2 >= fields.length) break
      rows.push({
        path: fields[i + 2] as string,
        origPath: fields[i + 1] as string,
        added,
        deleted,
      })
      i += 3
    }
  }
  return rows
}
