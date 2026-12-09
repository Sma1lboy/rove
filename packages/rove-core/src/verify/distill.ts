import type { OutcomeRecord } from "./types.ts"

export interface GuardCandidate {
  readonly kind: "deterministic_check" | "spatio_temporal_rule"
  readonly target: string
  readonly signal: string
  readonly occurrences: number
  readonly fileGlobs: readonly string[]
  readonly sampleTitles: readonly string[]
  readonly recommendation: string
}

export interface RoutingCalibrationHint {
  readonly vendorPair: string
  readonly total: number
  readonly blockRate: number
  readonly recommendation: string
}

export interface DistillGuardsResult {
  readonly recordsAnalyzed: number
  readonly minCount: number
  readonly deterministicChecks: readonly GuardCandidate[]
  readonly spatioTemporalRules: readonly GuardCandidate[]
  readonly routingCalibrations: readonly RoutingCalibrationHint[]
}

const STRUCTURAL_SIGNALS = new Set([
  "packaging_or_build",
  "global_listener",
  "dynamic_import_or_worker",
  "daemon_or_pty_lifecycle",
])

function globForFile(filePath: string): string {
  const parts = filePath.split("/")
  if (parts.length <= 2) return filePath
  return `${parts.slice(0, -1).join("/")}/**`
}

export function distillGuards(records: readonly OutcomeRecord[], minCount = 2): DistillGuardsResult {
  const fileClusters = new Map<string, { count: number; signals: Map<string, number>; titles: Set<string> }>()
  const signalClusters = new Map<string, { count: number; files: Set<string>; titles: Set<string> }>()
  const pairStats = new Map<string, { total: number; blocks: number }>()

  for (const rec of records) {
    const pairKey = `${rec.writerVendor}->${rec.verifierVendor ?? "none"}`
    const pair = pairStats.get(pairKey) ?? { total: 0, blocks: 0 }
    pair.total += 1
    if (rec.verdict === "BLOCK") pair.blocks += 1
    pairStats.set(pairKey, pair)

    if (rec.verdict !== "BLOCK" && rec.verdict !== "WARN") continue

    for (const file of rec.findingFiles) {
      const entry = fileClusters.get(file) ?? { count: 0, signals: new Map(), titles: new Set() }
      entry.count += 1
      for (const sig of rec.riskSignals) entry.signals.set(sig, (entry.signals.get(sig) ?? 0) + 1)
      for (const title of rec.findingTitles) entry.titles.add(title)
      fileClusters.set(file, entry)
    }

    for (const sig of rec.riskSignals) {
      const entry = signalClusters.get(sig) ?? { count: 0, files: new Set(), titles: new Set() }
      entry.count += 1
      for (const file of rec.findingFiles) entry.files.add(file)
      for (const title of rec.findingTitles) entry.titles.add(title)
      signalClusters.set(sig, entry)
    }
  }

  const deterministicChecks: GuardCandidate[] = []
  const spatioTemporalRules: GuardCandidate[] = []

  for (const [sig, entry] of [...signalClusters.entries()].sort((a, b) => b[1].count - a[1].count)) {
    if (entry.count < minCount || !STRUCTURAL_SIGNALS.has(sig)) continue
    const globs = [...new Set([...entry.files].map(globForFile))].sort().slice(0, 5)
    deterministicChecks.push({
      kind: "deterministic_check",
      target: sig,
      signal: sig,
      occurrences: entry.count,
      fileGlobs: globs,
      sampleTitles: [...entry.titles].slice(0, 4),
      recommendation: `Add a deterministic pre-pr or architecture invariant test covering "${sig}" changes under ${globs.join(", ") || "affected packages"}.`,
    })
  }

  for (const [file, entry] of [...fileClusters.entries()].sort((a, b) => b[1].count - a[1].count)) {
    if (entry.count < minCount) continue
    const topSignal = [...entry.signals.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "recurring_defect"
    spatioTemporalRules.push({
      kind: "spatio_temporal_rule",
      target: file,
      signal: topSignal,
      occurrences: entry.count,
      fileGlobs: [file, globForFile(file)],
      sampleTitles: [...entry.titles].slice(0, 4),
      recommendation: `Attach a path-scoped verification note to ${file} so future edits check: ${[...entry.titles].slice(0, 2).join("; ")}.`,
    })
  }

  const routingCalibrations: RoutingCalibrationHint[] = []
  for (const [vendorPair, stat] of [...pairStats.entries()].sort((a, b) => b[1].total - a[1].total)) {
    if (stat.total < minCount) continue
    const blockRate = Number((stat.blocks / stat.total).toFixed(3))
    if (blockRate >= 0.4) {
      routingCalibrations.push({
        vendorPair,
        total: stat.total,
        blockRate,
        recommendation: `High BLOCK rate (${Math.round(blockRate * 100)}% over ${stat.total} runs): keep cross-engine verification mandatory for this pair and consider upgrading default effort tier.`,
      })
    } else if (blockRate === 0 && stat.total >= Math.max(5, minCount)) {
      routingCalibrations.push({
        vendorPair,
        total: stat.total,
        blockRate,
        recommendation: `Zero BLOCKs over ${stat.total} runs: safe candidate for --if-risky selective gating on L0 changes.`,
      })
    }
  }

  return {
    recordsAnalyzed: records.length,
    minCount,
    deterministicChecks,
    spatioTemporalRules,
    routingCalibrations,
  }
}
