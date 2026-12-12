import type { ReviewDecision, ReviewSession } from "./review-result.ts"
export type VerifyRiskLevel = "L0" | "L1" | "L2"

export type VerifyVerdict = "PASS" | "WARN" | "BLOCK"

export type VerifyFindingSeverity = "high" | "medium" | "low"

export type VerifyRubricStatus = "PASS" | "FAIL" | "NEEDS_LIVE_CHECK"

export type VerifyEngineId = "codex" | "claude"

export interface VerifyRiskSignal {
  readonly code:
    | "cross_package"
    | "large_diff"
    | "global_listener"
    | "dynamic_import_or_worker"
    | "packaging_or_build"
    | "daemon_or_pty_lifecycle"
    | "cross_platform_path_or_ipc"
    | "ui_layout_or_reconciliation"
    | "runtime_probe_advised"
  readonly weight: "high" | "medium"
  readonly detail: string
  readonly files: readonly string[]
}

export interface VerifyRiskProfile {
  readonly level: VerifyRiskLevel
  readonly shouldVerify: boolean
  readonly filesChanged: number
  readonly insertions: number
  readonly deletions: number
  readonly packagesTouched: readonly string[]
  readonly signals: readonly VerifyRiskSignal[]
}

export interface VerifyRubricItem {
  readonly id: string
  readonly category: string
  readonly criterion: string
  readonly evidence_files: readonly string[]
  readonly status: VerifyRubricStatus
}

export interface VerifyFinding {
  readonly severity: VerifyFindingSeverity
  readonly title: string
  readonly file: string
  readonly symbol_or_line: string
  readonly mechanism: string
  readonly minimal_test: string
  readonly confidence: number
}

export interface VerifyModelOutput {
  readonly verdict: VerifyVerdict
  readonly summary: string
  readonly rubric: readonly VerifyRubricItem[]
  readonly findings: readonly VerifyFinding[]
}

export interface VerifyUsage {
  readonly inputTokens: number
  readonly cachedInputTokens: number
  readonly outputTokens: number
}

export interface ReviewTrail {
  readonly sessions?: readonly ReviewSession[]
  readonly decisions?: readonly ReviewDecision[]
  readonly candidates?: readonly VerifyFinding[]
}

export interface VerifyEvidencePacket extends ReviewTrail {
  readonly taskId: string
  readonly branch: string | null
  readonly baseRef: string
  readonly writerVendor: string
  readonly verifierVendor: VerifyEngineId | null
  readonly verifierModel: string | null
  readonly risk: VerifyRiskProfile
  readonly verdict: VerifyVerdict | "SKIPPED"
  readonly summary: string
  readonly rubric: readonly VerifyRubricItem[]
  readonly findings: readonly VerifyFinding[]
  readonly topFindings: readonly VerifyFinding[]
  readonly liveChecksNeeded: readonly VerifyRubricItem[]
  readonly elapsedMs: number
  readonly usage: VerifyUsage
  readonly skippedReason?: string
  readonly repairSent?: boolean
  readonly repairDeliveryId?: string | null
  readonly repairError?: string
  readonly uncoveredExtraRepos?: readonly string[]
  readonly outcomeId?: string
}

export interface OutcomeRecord extends ReviewTrail {
  readonly head?: string
  readonly findings?: readonly VerifyFinding[]
  readonly feedback?: readonly ReviewFeedback[]
  readonly id: string
  readonly ts: string
  readonly taskId: string
  readonly repo: string
  readonly branch: string | null
  readonly baseRef: string
  readonly writerVendor: string
  readonly verifierVendor: string | null
  readonly verifierModel: string | null
  readonly riskLevel: VerifyRiskLevel
  readonly riskSignals: readonly string[]
  readonly verdict: VerifyVerdict | "SKIPPED"
  readonly findingCount: number
  readonly highMedCount: number
  readonly liveCheckCount: number
  readonly findingFiles: readonly string[]
  readonly findingTitles: readonly string[]
  readonly elapsedMs: number
  readonly usage: VerifyUsage
  readonly repairSent: boolean
}

export interface OutcomeSummary {
  readonly total: number
  readonly byVerdict: Readonly<Record<string, number>>
  readonly byRiskLevel: Readonly<Record<string, number>>
  readonly byVendorPair: Readonly<Record<string, { total: number; blocks: number; warns: number; passes: number }>>
  readonly topHotFiles: readonly { file: string; count: number }[]
  readonly avgElapsedMs: number
  readonly totalInputTokens: number
  readonly totalCachedInputTokens: number
  readonly totalOutputTokens: number
}

export interface ReviewFeedback {
  readonly outcomeId: string
  readonly at: string
  readonly kind: "fixed" | "false-positive" | "regression" | "ci"
  readonly evidence: string
  readonly finding?: number
  readonly pull?: number
  readonly status?: string
  readonly merged?: boolean
}
