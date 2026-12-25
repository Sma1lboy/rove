import type { TaskRow } from "../../transport/protocol.ts"

export interface RowLists {
  readonly tasks?: readonly TaskRow[]
  readonly archived?: readonly TaskRow[]
}
type Loose = Record<string, unknown>
type Words = Readonly<Record<string, readonly (Loose | 0)[]>>

export interface PackedRows {
  readonly packed: { readonly gz: string; readonly size: number; readonly words: Words }
}

const PACKED = new Set<string>([
  "id",
  "repo",
  "kind",
  "status",
  "group",
  "rank",
  "model",
  "deleting",
  "pinned",
  "muted",
  "groupId",
  "kept",
  "archived",
  "routine",
  "noProject",
  "inboxBot",
  "order",
  "createdAt",
  "updatedAt",
  "prChip",
  "prChipStale",
  "hasPrompt",
  "startsAt",
  "workspaceOn",
  "repoId",
  "extraRepoCount",
  "parentTaskId",
  "dispatcherTaskId",
  "sharesWorkspaceOf",
  "workspace",
  "ownsBranch",
  "noWorktree",
  "worktreeRemoved",
] satisfies (keyof TaskRow)[])

const PACKED_PARTS: Readonly<Record<string, ReadonlySet<string>>> = {
  activity: new Set(["state", "forMs", "since"] satisfies (keyof NonNullable<TaskRow["activity"]>)[]),
  engine: new Set(["id", "protocol"] satisfies (keyof NonNullable<TaskRow["engine"]>)[]),
  changes: new Set(["added", "deleted", "ahead", "behind", "unreadable", "noRepo"]),
  autoFixCi: new Set(["attempts", "stopped"] satisfies (keyof NonNullable<TaskRow["autoFixCi"]>)[]),
  pr: new Set([
    "number",
    "url",
    "additions",
    "deletions",
    "lifecycle",
    "checkState",
    "reviewDecision",
    "mergeable",
    "mergeState",
    "headSha",
  ] satisfies (keyof NonNullable<TaskRow["pr"]>)[]),
}

function split(
  whole: Loose,
  packed: ReadonlySet<string>,
  nested: typeof PACKED_PARTS = {},
): { plain: Loose; words: Loose | 0 } {
  const plain: Loose = {}
  const words: Loose = {}
  for (const [key, value] of Object.entries(whole)) {
    const parts = nested[key]
    if (value === null || packed.has(key)) plain[key] = value
    else if (parts && value) {
      const inner = split(value as Loose, parts)
      plain[key] = inner.plain
      if (inner.words) words[key] = inner.words
    } else words[key] = value
  }
  return { plain, words: Object.keys(words).length > 0 ? words : 0 }
}

export function takeApart(lists: RowLists): { plain: Record<string, Loose[]>; words: Words } {
  const plain: Record<string, Loose[]> = {}
  const words: Record<string, (Loose | 0)[]> = {}
  for (const [name, rows] of Object.entries(lists) as [string, readonly TaskRow[]][]) {
    const parts = rows.map((row) => split({ ...row }, PACKED, PACKED_PARTS))
    plain[name] = parts.map((part) => part.plain)
    words[name] = parts.map((part) => part.words)
  }
  return { plain, words }
}

export function putTogether(plain: Readonly<Record<string, Loose[]>>, words: Words): RowLists {
  const lists: Record<string, TaskRow[]> = {}
  for (const [name, rows] of Object.entries(plain))
    lists[name] = rows.map((row, i) => {
      const said = words[name]?.[i]
      if (!said) return row as unknown as TaskRow
      for (const [key, value] of Object.entries(said))
        row[key] = PACKED_PARTS[key] && row[key] ? { ...(row[key] as Loose), ...(value as Loose) } : value
      return row as unknown as TaskRow
    })
  return lists
}
