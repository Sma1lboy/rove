import type { VerifyFinding, VerifyModelOutput, VerifyRubricItem, VerifyVerdict } from "./types.ts"

export interface ReviewSession {
  readonly taskId: string
  readonly role: string
  readonly engine: string
  readonly verdict: string
}
export interface ReviewDecision {
  readonly index: number
  readonly confirmed: boolean
  readonly reason: string
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("Expected a review object")
  return value as Record<string, unknown>
}
function string(value: unknown) {
  if (typeof value !== "string" || !value.trim()) throw Error("Missing review evidence")
  return value
}
function choice<T extends string>(value: unknown, options: readonly T[]): T {
  const name = string(value) as T
  if (!options.includes(name)) throw Error(`Unknown review value: ${name}`)
  return name
}

export function parseReview(raw: unknown): VerifyModelOutput {
  const row = object(raw)
  const verdict = choice<VerifyVerdict>(row.verdict, ["PASS", "WARN", "BLOCK"])
  if (!Array.isArray(row.rubric) || !row.rubric.length || !Array.isArray(row.findings)) throw Error("Incomplete review")
  const rubric = row.rubric.map((item): VerifyRubricItem => {
    const r = object(item)
    if (!Array.isArray(r.evidence_files) || !r.evidence_files.length) throw Error("Missing review paths")
    return {
      id: string(r.id),
      category: string(r.category),
      criterion: string(r.criterion),
      evidence_files: r.evidence_files.map(string),
      status: choice(r.status, ["PASS", "FAIL", "NEEDS_LIVE_CHECK"] as const),
    }
  })
  const findings = row.findings.map((item): VerifyFinding => {
    const f = object(item)
    if (typeof f.confidence !== "number" || !Number.isFinite(f.confidence) || f.confidence < 0 || f.confidence > 1)
      throw Error("Invalid confidence")
    return {
      severity: choice(f.severity, ["high", "medium", "low"] as const),
      title: string(f.title),
      file: string(f.file),
      symbol_or_line: string(f.symbol_or_line),
      mechanism: string(f.mechanism),
      minimal_test: string(f.minimal_test),
      confidence: f.confidence,
    }
  })
  if ((verdict === "BLOCK" || rubric.some((r) => r.status === "FAIL")) && !findings.length)
    throw Error("Negative review without findings")
  return { verdict, summary: string(row.summary), rubric, findings }
}

export function parseDecisions(raw: unknown, count: number): ReviewDecision[] {
  const { decisions } = object(raw)
  if (!Array.isArray(decisions) || decisions.length !== count) throw Error("Validator did not cover all findings")
  const seen = new Set<number>()
  return decisions.map((item) => {
    const d = object(item)
    if (
      typeof d.index !== "number" ||
      !Number.isInteger(d.index) ||
      d.index < 1 ||
      d.index > count ||
      seen.has(d.index) ||
      typeof d.confirmed !== "boolean"
    )
      throw Error("Invalid validation decision")
    seen.add(d.index)
    return { index: d.index, confirmed: d.confirmed, reason: string(d.reason) }
  })
}

export function mergeReviews(outputs: VerifyModelOutput[], decisions: ReviewDecision[]): VerifyModelOutput {
  const confirmed = new Set(decisions.filter((d) => d.confirmed).map((d) => d.index))
  let index = 0
  const kept: VerifyFinding[] = []
  let block = false
  for (const out of outputs) {
    for (const f of out.findings) {
      if (!confirmed.has(++index)) continue
      if (f.severity === "high" || out.verdict === "BLOCK") block = true
      if (!kept.some((k) => k.file === f.file && k.title === f.title)) kept.push(f)
    }
  }
  if (index !== decisions.length || !outputs.length) throw Error("Incomplete validation")
  return {
    verdict: block
      ? "BLOCK"
      : kept.length || outputs.some((o) => o.verdict === "WARN" && !o.findings.length)
        ? "WARN"
        : "PASS",
    summary: decisions.length
      ? `Confirmed ${kept.length} of ${index} findings. ${kept.map((f) => f.title).join("; ")}`
      : outputs.map((o) => o.summary).join("\n"),
    rubric: outputs.flatMap((o) => o.rubric),
    findings: kept,
  }
}
