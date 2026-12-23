export interface UsageEntry {
  readonly at: number
  readonly model: string
  readonly input: number
  readonly output: number
  readonly cacheRead: number
  readonly cacheWrite: number
  readonly cacheWrite1h?: number
  readonly key?: string
  readonly cost?: number
}

export type ParseState = Record<string, unknown>

export interface JsonlUsageLog {
  readonly kind: "jsonl"
  roots(): readonly string[]
  readonly needles: readonly string[]
  folderOf?(cwd: string): string
  parse(line: string, state: ParseState): UsageEntry | null
}

export interface QueryUsageLog {
  readonly kind: "query"
  read(since: number): Promise<readonly UsageEntry[]>
}

export type EngineUsageLog = JsonlUsageLog | QueryUsageLog

export function finite(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0
}
