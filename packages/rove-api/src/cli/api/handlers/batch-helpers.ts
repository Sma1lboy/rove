import { readFileSync } from "node:fs"
import { isAbsolute, resolve } from "node:path"
import { expandTilde } from "@sma1lboy/rove-core/lib/node/path-home.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { ApiError, helpStep, splitDaemonCode } from "../verbs/types.ts"

export const DEFAULT_BATCH_CONCURRENCY = 8
export const MAX_BATCH_CONCURRENCY = 32
export const MAX_BATCH_OPS = 100

export function readBatchSource(file: string | undefined, cwd: string | undefined, cli: boolean): string {
  if (!cli) {
    throw new ApiError(
      "over socket or bridge, pass --ops instead of reading a file or stdin",
      "BAD_FLAG",
      helpStep("batch"),
    )
  }
  const target = file ?? "-"
  if (target === "-") {
    try {
      return readFileSync(0, "utf8")
    } catch (err) {
      throw new ApiError(`could not read batch ops from stdin: ${errorMessage(err)}`, "BAD_FLAG")
    }
  }
  const expanded = expandTilde(target)
  const resolved = isAbsolute(expanded) ? expanded : resolve(cwd ?? process.cwd(), expanded)
  try {
    return readFileSync(resolved, "utf8")
  } catch (err) {
    throw new ApiError(`could not read --file ${target}: ${errorMessage(err)}`, "BAD_FLAG")
  }
}

export function parseBatchEntries(raw: string): unknown[] {
  const trimmed = raw.trim()
  if (!trimmed) {
    throw new ApiError("batch input is empty — pass a JSON array or NDJSON of { verb, params? } objects", "BAD_FLAG")
  }
  let entries: unknown[]
  if (trimmed.startsWith("[")) {
    let parsed: unknown
    try {
      parsed = JSON.parse(trimmed)
    } catch (err) {
      throw new ApiError(`invalid batch JSON: ${err instanceof Error ? err.message : String(err)}`, "BAD_FLAG")
    }
    if (!Array.isArray(parsed)) throw new ApiError("batch JSON must be an array of op objects", "BAD_FLAG")
    entries = parsed
  } else {
    const lines = trimmed
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
    entries = lines.map((line, i) => {
      try {
        return JSON.parse(line)
      } catch (err) {
        throw new ApiError(
          `invalid NDJSON on line ${i + 1}: ${err instanceof Error ? err.message : String(err)}`,
          "BAD_FLAG",
        )
      }
    })
  }
  if (entries.length === 0) {
    throw new ApiError("batch contains zero ops — pass at least one { verb, params? } object", "BAD_FLAG")
  }
  if (entries.length > MAX_BATCH_OPS) {
    throw new ApiError(`batch of ${entries.length} ops exceeds the cap of ${MAX_BATCH_OPS}`, "BAD_FLAG")
  }
  return entries
}

export function parseTaskIds(raw: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const part of raw.split(",")) {
    const id = part.trim()
    if (!id || seen.has(id)) continue
    seen.add(id)
    out.push(id)
  }
  if (out.length === 0) {
    throw new ApiError("--task-ids must list at least one task id (e.g. id1,id2)", "BAD_FLAG")
  }
  return out
}

export async function mapConcurrent<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) return []
  const cap = Math.max(1, Math.min(limit, items.length))
  const results = new Array<R>(items.length)
  let next = 0
  const worker = async (): Promise<void> => {
    for (;;) {
      const index = next++
      if (index >= items.length) return
      results[index] = await fn(items[index] as T, index)
    }
  }
  await Promise.all(Array.from({ length: cap }, worker))
  return results
}

export function batchFailureRow(
  taskId: string,
  err: unknown,
): {
  readonly taskId: string
  readonly status: "failed"
  readonly error: string
  readonly code?: string
} {
  const message = errorMessage(err)
  const coded = err instanceof ApiError ? { code: err.code, rest: message } : splitDaemonCode(message)
  return {
    taskId,
    status: "failed",
    error: coded?.rest ?? message,
    ...(coded ? { code: coded.code } : {}),
  }
}
