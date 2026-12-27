import type { CheckpointsLeft } from "./child-contracts.ts"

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
  readonly remove?: true
  readonly cascade?: true
}

export interface FarArchiveProblem {
  readonly id: string
  readonly machine: string
  readonly promote?: true
  readonly undo?: true
  readonly remove?: true
  readonly cascade?: true
  readonly gone?: readonly string[]
  readonly checkpointsLeft?: readonly CheckpointsLeft[]
  readonly refused: readonly {
    readonly taskId: string
    readonly rows: readonly ArchivePreflightRow[]
    readonly reason?: string
  }[]
  readonly failed: readonly { readonly taskId: string; readonly error: string; readonly code?: string }[]
}

export interface FarArchives {
  readonly over: Readonly<Record<string, boolean>>
  readonly gone?: readonly string[]
  readonly problems: readonly FarArchiveProblem[]
}
