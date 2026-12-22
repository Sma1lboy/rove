export type ArchiveBlock = "working" | "waiting" | "queued" | "background" | "unknown"

export interface ArchivePreflightRow {
  readonly taskId: string
  readonly live: number
  readonly blocked?: ArchiveBlock
  readonly lost?: true
  readonly backgroundUnknown?: true
}
