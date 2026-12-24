import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { expandTilde } from "@sma1lboy/rove-core/lib/node/path-home.ts"
import { ApiError } from "../../verbs/types.ts"

export interface ReportBody {
  readonly delivery?: string
  readonly outcome?: string
  readonly summary?: string
  readonly evidence?: readonly string[]
  readonly next?: string
}

export function readReportBody(
  source: string,
  read = (path: string): string => readFileSync(path, "utf8"),
): ReportBody {
  const raw = source === "-" ? readFileSync(0, "utf8") : read(resolve(process.cwd(), expandTilde(source)))
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new ApiError(`--json ${source} is not valid JSON`, "BAD_FLAG")
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new ApiError("--json must be an object: {delivery, outcome, summary, evidence?, next?}", "BAD_FLAG")
  }
  const body = parsed as Record<string, unknown>
  const evidence = body.evidence
  if (evidence !== undefined && (!Array.isArray(evidence) || evidence.some((e) => typeof e !== "string"))) {
    throw new ApiError("evidence must be an array of strings", "BAD_FLAG")
  }
  for (const key of ["delivery", "outcome", "summary", "next"] as const) {
    if (body[key] !== undefined && typeof body[key] !== "string")
      throw new ApiError(`${key} must be a string`, "BAD_FLAG")
  }
  return body as ReportBody
}
