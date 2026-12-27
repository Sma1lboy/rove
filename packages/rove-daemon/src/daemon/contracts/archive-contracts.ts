export type ArchiveBlock = "working" | "waiting" | "queued" | "background" | "unknown"

export interface ArchivePreflightRow {
  readonly taskId: string
  readonly live: number
  readonly blocked?: ArchiveBlock
  readonly lost?: true
  readonly backgroundUnknown?: true
}

export interface FarArchiveRequest {
  readonly id: string
  readonly machine: string
  readonly taskIds: readonly string[]
  readonly promote?: true
  readonly force?: true
  readonly sure?: true
}

export interface FarArchiveProblem {
  readonly id: string
  readonly machine: string
  readonly promote?: true
  readonly undo?: true
  readonly refused: readonly { readonly taskId: string; readonly rows: readonly ArchivePreflightRow[] }[]
  readonly failed: readonly { readonly taskId: string; readonly error: string; readonly code?: string }[]
}

export interface FarArchives {
  readonly over: Readonly<Record<string, boolean>>
  readonly problems: readonly FarArchiveProblem[]
}
