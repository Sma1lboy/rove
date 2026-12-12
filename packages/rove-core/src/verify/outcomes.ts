import { randomUUID } from "node:crypto"
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs"
import { dirname } from "node:path"
import { outcomesLedgerPath } from "../env.ts"
import type { OutcomeRecord, OutcomeSummary, ReviewFeedback, VerifyEvidencePacket } from "./types.ts"

export interface OutcomeFilter {
  readonly repo?: string
  readonly taskId?: string
  readonly verdict?: string
  readonly writerVendor?: string
  readonly verifierVendor?: string
  readonly limit?: number
}

export function createOutcomeRecord(packet: VerifyEvidencePacket, repo: string): OutcomeRecord {
  const highMedCount = packet.findings.filter((f) => f.severity === "high" || f.severity === "medium").length
  return {
    id: `out-${randomUUID().slice(0, 12)}`,
    ts: new Date().toISOString(),
    taskId: packet.taskId,
    repo,
    branch: packet.branch,
    baseRef: packet.baseRef,
    writerVendor: packet.writerVendor,
    verifierVendor: packet.verifierVendor,
    verifierModel: packet.verifierModel,
    riskLevel: packet.risk.level,
    riskSignals: packet.risk.signals.map((s) => s.code),
    verdict: packet.verdict,
    findings: packet.findings,
    sessions: packet.sessions,
    decisions: packet.decisions,
    candidates: packet.candidates,
    findingCount: packet.findings.length,
    highMedCount,
    liveCheckCount: packet.liveChecksNeeded.length,
    findingFiles: [...new Set(packet.findings.map((f) => f.file))],
    findingTitles: packet.findings.slice(0, 5).map((f) => f.title),
    elapsedMs: packet.elapsedMs,
    usage: packet.usage,
    repairSent: Boolean(packet.repairSent),
  }
}

export function appendOutcome(record: OutcomeRecord, ledgerPath = outcomesLedgerPath()): void {
  mkdirSync(dirname(ledgerPath), { recursive: true })
  appendFileSync(ledgerPath, `${JSON.stringify(record)}\n`, { encoding: "utf8", mode: 0o600 })
}

export function appendFeedback(event: ReviewFeedback, ledgerPath = outcomesLedgerPath()): void {
  appendFileSync(`${ledgerPath}.feedback`, `${JSON.stringify(event)}\n`, { encoding: "utf8", mode: 0o600 })
}

function readFeedback(ledgerPath: string, rows: OutcomeRecord[]) {
  const path = `${ledgerPath}.feedback`
  if (!existsSync(path)) return rows
  const events = new Map<string, ReviewFeedback[]>()
  for (const line of readFileSync(path, "utf8").split("\n")) {
    if (!line) continue
    try {
      const event = JSON.parse(line) as ReviewFeedback
      const list = events.get(event.outcomeId) ?? []
      list.push(event)
      events.set(event.outcomeId, list)
    } catch {}
  }
  return rows.map((row) => (events.has(row.id) ? { ...row, feedback: events.get(row.id) } : row))
}

export function readOutcomes(filter: OutcomeFilter = {}, ledgerPath = outcomesLedgerPath()): OutcomeRecord[] {
  if (!existsSync(ledgerPath)) return []
  const raw = readFileSync(ledgerPath, "utf8")
  const rows: OutcomeRecord[] = []
  for (const line of raw.split("\n")) {
    const trimmed = line.trim()
    if (!trimmed) continue
    try {
      const parsed = JSON.parse(trimmed) as OutcomeRecord
      if (filter.repo && parsed.repo !== filter.repo) continue
      if (filter.taskId && parsed.taskId !== filter.taskId) continue
      if (filter.verdict && parsed.verdict !== filter.verdict) continue
      if (filter.writerVendor && parsed.writerVendor !== filter.writerVendor) continue
      if (filter.verifierVendor && parsed.verifierVendor !== filter.verifierVendor) continue
      rows.push(parsed)
    } catch {}
  }
  const limit = filter.limit ?? 50
  return readFeedback(ledgerPath, limit > 0 ? rows.slice(-limit) : rows)
}

export function summarizeOutcomes(records: readonly OutcomeRecord[]): OutcomeSummary {
  const byVerdict: Record<string, number> = {}
  const byRiskLevel: Record<string, number> = {}
  const byVendorPair: Record<string, { total: number; blocks: number; warns: number; passes: number }> = {}
  const fileCounts = new Map<string, number>()
  let elapsedSum = 0
  let totalInputTokens = 0
  let totalCachedInputTokens = 0
  let totalOutputTokens = 0

  for (const r of records) {
    byVerdict[r.verdict] = (byVerdict[r.verdict] ?? 0) + 1
    byRiskLevel[r.riskLevel] = (byRiskLevel[r.riskLevel] ?? 0) + 1
    const pairKey = `${r.writerVendor}->${r.verifierVendor ?? "none"}`
    const pair = byVendorPair[pairKey] ?? { total: 0, blocks: 0, warns: 0, passes: 0 }
    pair.total += 1
    if (r.verdict === "BLOCK") pair.blocks += 1
    else if (r.verdict === "WARN") pair.warns += 1
    else if (r.verdict === "PASS") pair.passes += 1
    byVendorPair[pairKey] = pair

    for (const file of r.findingFiles) {
      fileCounts.set(file, (fileCounts.get(file) ?? 0) + 1)
    }
    elapsedSum += r.elapsedMs
    totalInputTokens += r.usage.inputTokens
    totalCachedInputTokens += r.usage.cachedInputTokens
    totalOutputTokens += r.usage.outputTokens
  }

  const topHotFiles = [...fileCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 10)
    .map(([file, count]) => ({ file, count }))

  return {
    total: records.length,
    byVerdict,
    byRiskLevel,
    byVendorPair,
    topHotFiles,
    avgElapsedMs: records.length > 0 ? Math.round(elapsedSum / records.length) : 0,
    totalInputTokens,
    totalCachedInputTokens,
    totalOutputTokens,
  }
}
