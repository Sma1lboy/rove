import type { ApiErrorBody, ApiParams } from "@sma1lboy/rove-daemon/daemon/protocol"
import { DEFAULT_BATCH_CONCURRENCY, MAX_BATCH_CONCURRENCY, mapConcurrent, readBatchSource } from "./batch-helpers.ts"
import { ApiError, type VerbContext, type VerbSpec, helpStep } from "./types.ts"

export const MAX_BATCH_OPS = 100

interface BatchOp {
  readonly index: number
  readonly id?: string
  readonly verb: string
  readonly params?: ApiParams
  readonly argv?: readonly string[]
}

type BatchOpResult =
  | { readonly index: number; readonly id?: string; readonly verb: string; readonly ok: true; readonly result: unknown }
  | {
      readonly index: number
      readonly id?: string
      readonly verb: string
      readonly ok: false
      readonly error: ApiErrorBody
    }
  | {
      readonly index: number
      readonly id?: string
      readonly verb: string
      readonly ok: false
      readonly skipped: true
    }

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function parseOpObject(raw: unknown, index: number, canonicalName?: (name: string) => string | undefined): BatchOp {
  if (!isPlainObject(raw)) {
    throw new ApiError(`batch op #${index} must be a JSON object`, "BAD_FLAG", helpStep("batch"))
  }
  if (typeof raw.verb !== "string" || raw.verb.trim() === "") {
    throw new ApiError(`batch op #${index} needs a non-empty string "verb"`, "BAD_FLAG", helpStep("batch"))
  }
  const verb = raw.verb.trim()
  if (verb === "batch" || canonicalName?.(verb) === "batch") {
    throw new ApiError(`batch op #${index} cannot nest "batch" inside "batch"`, "BAD_FLAG", helpStep("batch"))
  }
  if (raw.id !== undefined && typeof raw.id !== "string") {
    throw new ApiError(`batch op #${index} "id" must be a string`, "BAD_FLAG", helpStep("batch"))
  }
  if (raw.params !== undefined && raw.argv !== undefined) {
    throw new ApiError(`batch op #${index} cannot set both "params" and "argv"`, "BAD_FLAG", helpStep("batch"))
  }
  if (raw.params !== undefined && !isPlainObject(raw.params)) {
    throw new ApiError(`batch op #${index} "params" must be a JSON object`, "BAD_FLAG", helpStep("batch"))
  }
  if (raw.argv !== undefined && (!Array.isArray(raw.argv) || !raw.argv.every((item) => typeof item === "string"))) {
    throw new ApiError(`batch op #${index} "argv" must be an array of strings`, "BAD_FLAG", helpStep("batch"))
  }
  return {
    index,
    ...(raw.id !== undefined ? { id: raw.id } : {}),
    verb,
    ...(raw.params !== undefined ? { params: raw.params as ApiParams } : {}),
    ...(raw.argv !== undefined ? { argv: raw.argv as readonly string[] } : {}),
  }
}

export function parseBatchOps(raw: string, canonicalName?: (name: string) => string | undefined): BatchOp[] {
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
  return entries.map((entry, index) => parseOpObject(entry, index, canonicalName))
}

export async function handleBatch(ctx: VerbContext): Promise<unknown> {
  const opsFlag = ctx.args.str("ops")
  const fileFlag = ctx.args.str("file")
  if (opsFlag !== undefined && fileFlag !== undefined) {
    throw new ApiError("pass --ops or --file, not both", "CONFLICTING_FLAGS", helpStep("batch"))
  }
  const sequential = ctx.args.bool("sequential") ?? false
  const stopOnError = ctx.args.bool("stop-on-error") ?? false
  const concurrencyFlag = ctx.args.int("concurrency")
  if (concurrencyFlag !== undefined && (sequential || stopOnError)) {
    throw new ApiError(
      "--concurrency conflicts with --sequential / --stop-on-error",
      "CONFLICTING_FLAGS",
      helpStep("batch"),
    )
  }
  if (concurrencyFlag !== undefined && concurrencyFlag > MAX_BATCH_CONCURRENCY) {
    throw new ApiError(`--concurrency cannot exceed ${MAX_BATCH_CONCURRENCY}`, "BAD_FLAG", helpStep("batch"))
  }

  const [{ errorBody, runVerb, toApiError }, { findVerb }] = await Promise.all([
    import("./invoke.ts"),
    import("./verbs.ts"),
  ])
  const raw = opsFlag ?? readBatchSource(fileFlag, ctx.caller.cwd, ctx.caller.cli)
  const ops = parseBatchOps(raw, (name) => findVerb(name)?.name)
  const concurrency = sequential || stopOnError ? 1 : (concurrencyFlag ?? DEFAULT_BATCH_CONCURRENCY)

  const runOneOp = async (op: BatchOp): Promise<BatchOpResult> => {
    const base = { index: op.index, ...(op.id !== undefined ? { id: op.id } : {}), verb: op.verb }
    try {
      const spec = findVerb(op.verb)
      if (spec?.cliOnly) {
        throw new ApiError(`"${op.verb}" streams over stdout/stdin and cannot run inside \`batch\``, "CLI_ONLY_VERB")
      }
      const input = op.argv !== undefined ? { argv: op.argv } : { params: op.params ?? {} }
      const result = await runVerb(op.verb, input, { client: ctx.client, runtime: ctx.runtime, caller: ctx.caller })
      return { ...base, ok: true, result }
    } catch (err) {
      return { ...base, ok: false, error: errorBody(toApiError(err)) }
    }
  }

  let results: BatchOpResult[]
  if (stopOnError) {
    results = []
    let stopped = false
    for (const op of ops) {
      if (stopped) {
        results.push({
          index: op.index,
          ...(op.id !== undefined ? { id: op.id } : {}),
          verb: op.verb,
          ok: false,
          skipped: true,
        })
        continue
      }
      const outcome = await runOneOp(op)
      results.push(outcome)
      if (!outcome.ok) stopped = true
    }
  } else {
    results = await mapConcurrent(ops, concurrency, (op) => runOneOp(op))
  }

  const succeeded = results.filter((r) => r.ok).length
  const skipped = results.filter((r) => "skipped" in r && r.skipped).length
  const failures = results.length - succeeded - skipped
  return {
    ok: failures === 0,
    count: results.length,
    succeeded,
    failures,
    ...(skipped > 0 ? { skipped } : {}),
    results,
  }
}

export const BATCH_VERB: VerbSpec = {
  name: "batch",
  group: "drive",
  summary:
    "Run many `rove api` verbs over one daemon session — concurrent and asynchronous by default. Pass a JSON array or NDJSON of `{ verb, params?, argv?, id? }` objects via --ops, --file PATH, or stdin (CLI default when neither flag is given). Runs up to --concurrency ops in parallel (default 8, max 32; pass --sequential for ordered 1-by-1 execution, or --stop-on-error to halt after the first failure and mark the rest skipped). Returns { ok, count, succeeded, failures, skipped?, results } with one entry per op in input order; each entry carries { index, id?, verb, ok, result? | error? | skipped? }. Nested `batch` and streaming `cliOnly` verbs are refused.",
  flags: [
    {
      name: "ops",
      type: "string",
      placeholder: "JSON",
      description:
        "Inline JSON array or NDJSON of `{ verb, params?, argv?, id? }` ops (max 100). Works over CLI, socket and bridge. Conflicts with --file.",
    },
    {
      name: "file",
      type: "string",
      placeholder: "PATH",
      description:
        "Read the JSON array or NDJSON ops from PATH (`-` = stdin; CLI default when --ops is omitted). Conflicts with --ops.",
    },
    {
      name: "concurrency",
      type: "int",
      default: String(DEFAULT_BATCH_CONCURRENCY),
      placeholder: "N",
      description: `Max ops running in parallel (default ${DEFAULT_BATCH_CONCURRENCY}, max ${MAX_BATCH_CONCURRENCY}). Conflicts with --sequential and --stop-on-error.`,
    },
    {
      name: "sequential",
      type: "bool",
      description: "Run ops strictly one-by-one in input order instead of concurrently.",
    },
    {
      name: "stop-on-error",
      type: "bool",
      description: "Run sequentially and stop after the first failed op, marking remaining ops skipped.",
    },
  ],
  handler: handleBatch,
}
