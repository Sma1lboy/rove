import type { VerifyEvidencePacket, VerifyFinding, VerifyRiskProfile } from "./types.ts"

const SEVERITY_WEIGHT: Readonly<Record<VerifyFinding["severity"], number>> = {
  high: 3,
  medium: 2,
  low: 1,
}

export const VERIFY_OUTPUT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["verdict", "summary", "rubric", "findings"],
  properties: {
    verdict: { type: "string", enum: ["BLOCK", "WARN", "PASS"] },
    summary: { type: "string" },
    rubric: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "category", "criterion", "evidence_files", "status"],
        properties: {
          id: { type: "string" },
          category: { type: "string" },
          criterion: { type: "string" },
          evidence_files: { type: "array", items: { type: "string" } },
          status: { type: "string", enum: ["PASS", "FAIL", "NEEDS_LIVE_CHECK"] },
        },
      },
    },
    findings: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["severity", "title", "file", "symbol_or_line", "mechanism", "minimal_test", "confidence"],
        properties: {
          severity: { type: "string", enum: ["high", "medium", "low"] },
          title: { type: "string" },
          file: { type: "string" },
          symbol_or_line: { type: "string" },
          mechanism: { type: "string" },
          minimal_test: { type: "string" },
          confidence: { type: "number" },
        },
      },
    },
  },
} as const

export interface VerifierPromptInput {
  readonly taskTitle: string
  readonly branch: string | null
  readonly baseRef: string
  readonly diffStat: string
  readonly diffText: string
  readonly risk: VerifyRiskProfile
  readonly maxInlineDiffBytes?: number
}

const DEFAULT_MAX_INLINE_DIFF = 90_000

export function buildVerifierPrompt(input: VerifierPromptInput): string {
  const maxBytes = input.maxInlineDiffBytes ?? DEFAULT_MAX_INLINE_DIFF
  const truncated = input.diffText.length > maxBytes
  const inlineDiff = truncated
    ? `${input.diffText.slice(0, maxBytes)}\n\n[diff truncated at ${maxBytes} chars; inspect remaining changed files directly in the workspace]`
    : input.diffText

  const signalsBlock =
    input.risk.signals.length > 0
      ? input.risk.signals.map((s) => `- [${s.weight}] ${s.code}: ${s.detail} (${s.files.join(", ")})`).join("\n")
      : "- none (L0 low-signal diff)"

  return [
    "You are an independent, skeptical Agentic Rubric Verifier auditing a branch BEFORE it is merged.",
    "The current working directory is the branch worktree with the changes applied.",
    "",
    `Task: ${input.taskTitle}`,
    `Branch: ${input.branch ?? "(detached)"} against ${input.baseRef}`,
    `Deterministic risk tier: ${input.risk.level} (${input.risk.filesChanged} files, +${input.risk.insertions}/-${input.risk.deletions})`,
    "Detected risk signals:",
    signalsBlock,
    "",
    "Follow this strict dual-track verification protocol:",
    "Phase 1 — Explore & Build Contextual Rubric (3 to 6 concrete items):",
    "- Track A (Local diff-hunk invariants): Include at least 1 rubric item verifying local line-level correctness in the diff itself (React conditional wrapping/remounting, missing keys, swallowed non-throwing error payloads, buffer flush before handoff/exit, boundary checks).",
    "- Track B (Repo-wide contracts & consumers): Do NOT audit the diff in isolation. Actively inspect sibling implementations of the same abstraction, callers, global event/error consumers, dynamic import/Worker/relay loaders, build/packaging manifests, and cross-platform/cross-surface consumers in the repository.",
    "- Every rubric item must name concrete file paths from this repository.",
    "",
    "Phase 2 — Adversarial Verification & Calibrated Verdict:",
    "- Hunt for concrete bugs, omitted sibling contracts, race conditions, packaging omissions, cross-platform failures, or semantic conflicts with existing code.",
    "- Explicitly IGNORE PR-body formatting, changelog/changeset presence, UI screenshot markdown format, and style/naming nitpicks (other deterministic gates own those). Focus strictly on code correctness, runtime behavior, and packaging/contract integrity.",
    "- Only report mechanism-backed defects with exact file path, symbol/line, concrete failure chain, and a minimal repro/test.",
    "- Mark rubric items NEEDS_LIVE_CHECK when static inspection cannot prove runtime behavior (touch gestures, GPU/CLS layout shift, audio/ASR behavior, OS-specific kernel behavior).",
    '- If no material defect exists, return verdict "PASS" with empty or low-only findings.',
    "",
    "Return ONLY valid JSON conforming to the output schema.",
    "",
    "=== DIFF STAT ===",
    input.diffStat || "(empty)",
    "",
    "=== UNIFIED DIFF ===",
    inlineDiff || "(empty)",
  ].join("\n")
}

export function rankTopFindings(findings: readonly VerifyFinding[], limit = 3): VerifyFinding[] {
  return [...findings]
    .filter((f) => f.severity === "high" || f.severity === "medium")
    .sort((a, b) => {
      const scoreDiff = SEVERITY_WEIGHT[b.severity] * b.confidence - SEVERITY_WEIGHT[a.severity] * a.confidence
      if (Math.abs(scoreDiff) > 1e-6) return scoreDiff
      return SEVERITY_WEIGHT[b.severity] - SEVERITY_WEIGHT[a.severity]
    })
    .slice(0, limit)
}

export function formatRepairPrompt(packet: VerifyEvidencePacket): string {
  const items = packet.topFindings.length > 0 ? packet.topFindings : packet.findings.slice(0, 3)
  const lines = [
    `[ROVE VERIFY — ${packet.verdict}] Independent ${packet.verifierVendor ?? "verifier"} audit found ${items.length} blocking issue(s) on branch ${packet.branch ?? packet.taskId}:`,
    "",
  ]
  items.forEach((f, idx) => {
    lines.push(`${idx + 1}. [${f.severity.toUpperCase()}] ${f.title}`)
    lines.push(`   Location: ${f.file} (${f.symbol_or_line})`)
    lines.push(`   Mechanism: ${f.mechanism}`)
    lines.push(`   Verify with: ${f.minimal_test}`)
    lines.push("")
  })
  lines.push(
    "Fix each confirmed issue, add or update a targeted regression test, commit your fix, and report back which items were fixed vs. disproved with evidence.",
  )
  return lines.join("\n")
}
