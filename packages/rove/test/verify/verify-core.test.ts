import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  appendOutcome,
  createOutcomeRecord,
  readOutcomes,
  summarizeOutcomes,
} from "@sma1lboy/rove-core/verify/outcomes.ts"
import { analyzeDiffRisk, parseNumstat } from "@sma1lboy/rove-core/verify/risk.ts"
import { buildVerifierPrompt, formatRepairPrompt, rankTopFindings } from "@sma1lboy/rove-core/verify/rubric.ts"
import { pickVerifierEngine, runVerifier } from "@sma1lboy/rove-core/verify/runner.ts"
import type { VerifyEvidencePacket, VerifyFinding, VerifyModelOutput } from "@sma1lboy/rove-core/verify/types.ts"
import { afterEach, describe, expect, test } from "vitest"

const scratchDirs: string[] = []
function makeScratch(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  scratchDirs.push(dir)
  return dir
}

afterEach(() => {
  while (scratchDirs.length > 0) {
    const dir = scratchDirs.pop()
    if (dir) rmSync(dir, { recursive: true, force: true })
  }
})

describe("analyzeDiffRisk", () => {
  test("classifies a small single-package diff without side effects as L0", () => {
    const numstat = "12\t4\tpackages/rove-core/src/lib/format.ts\n"
    const diff = [
      "+++ b/packages/rove-core/src/lib/format.ts",
      "+export function trimName(s: string): string {",
      "+  return s.trim()",
      "+}",
    ].join("\n")

    const profile = analyzeDiffRisk(diff, parseNumstat(numstat))
    expect(profile.level).toBe("L0")
    expect(profile.shouldVerify).toBe(false)
    expect(profile.signals).toEqual([])
    expect(profile.filesChanged).toBe(1)
    expect(profile.insertions).toBe(12)
    expect(profile.deletions).toBe(4)
  })

  test("detects global listener, dynamic import, cross-package, and packaging signals as L2", () => {
    const numstat = [
      "45\t2\tpackages/rove-web/src/desktop/version-reload.ts",
      "10\t0\tpackages/rove-desktop/electron-builder.yml",
    ].join("\n")
    const diff = [
      "+++ b/packages/rove-web/src/desktop/version-reload.ts",
      '+window.addEventListener("vite:preloadError", () => reload())',
      "+const mod = await import(url)",
    ].join("\n")

    const profile = analyzeDiffRisk(diff, parseNumstat(numstat))
    expect(profile.level).toBe("L2")
    expect(profile.shouldVerify).toBe(true)
    const codes = profile.signals.map((s) => s.code)
    expect(codes).toContain("cross_package")
    expect(codes).toContain("global_listener")
    expect(codes).toContain("dynamic_import_or_worker")
    expect(codes).toContain("packaging_or_build")
  })

  test("flags daemon/pty lifecycle paths as high-weight signals", () => {
    const numstat = "20\t5\tpackages/rove-daemon/src/daemon/pty/pty-host.ts\n"
    const diff = ["+++ b/packages/rove-daemon/src/daemon/pty/pty-host.ts", "+this.flushOutput()"].join("\n")
    const profile = analyzeDiffRisk(diff, parseNumstat(numstat))
    expect(profile.level).toBe("L1")
    expect(profile.shouldVerify).toBe(true)
    expect(profile.signals.map((s) => s.code)).toContain("daemon_or_pty_lifecycle")
  })
})

describe("rubric prompt and ranking", () => {
  test("buildVerifierPrompt includes both local and repo-wide tracks and risk signals", () => {
    const risk = analyzeDiffRisk(
      '+++ b/packages/rove-web/src/desktop/version-reload.ts\n+window.addEventListener("vite:preloadError", fn)\n',
      [{ path: "packages/rove-web/src/desktop/version-reload.ts", added: 20, deleted: 0 }],
    )
    const prompt = buildVerifierPrompt({
      taskTitle: "Reload on stale chunk",
      branch: "fix/stale-chunk",
      baseRef: "origin/main",
      diffStat: "1 file changed, 20 insertions(+)",
      diffText: "+window.addEventListener(...)",
      risk,
    })

    expect(prompt).toContain("Track A (Local diff-hunk invariants)")
    expect(prompt).toContain("Track B (Repo-wide contracts & consumers)")
    expect(prompt).toContain("global_listener")
    expect(prompt).toContain("IGNORE PR-body formatting")
  })

  test("rankTopFindings prioritizes severity * confidence and filters low-severity items", () => {
    const mk = (severity: VerifyFinding["severity"], confidence: number, title: string): VerifyFinding => ({
      severity,
      title,
      file: "a.ts",
      symbol_or_line: "L1",
      mechanism: "m",
      minimal_test: "t",
      confidence,
    })
    const ranked = rankTopFindings(
      [
        mk("low", 1.0, "nit"),
        mk("medium", 0.9, "med-1"),
        mk("high", 0.95, "high-1"),
        mk("medium", 0.99, "med-2"),
        mk("high", 0.7, "high-2"),
      ],
      3,
    )
    expect(ranked.map((r) => r.title)).toEqual(["high-1", "high-2", "med-2"])
  })

  test("formatRepairPrompt emits actionable repair instructions", () => {
    const packet: VerifyEvidencePacket = {
      taskId: "t1",
      branch: "fix/a",
      baseRef: "origin/main",
      writerVendor: "claude",
      verifierVendor: "codex",
      verifierModel: null,
      risk: analyzeDiffRisk("", []),
      verdict: "BLOCK",
      summary: "Missing flush",
      rubric: [],
      findings: [],
      topFindings: [
        {
          severity: "high",
          title: "Unflushed PTY buffer on handoff",
          file: "packages/rove-daemon/src/daemon/pty/pty-host.ts",
          symbol_or_line: "releaseForHandoff",
          mechanism: "Pending coalesced bytes are dropped.",
          minimal_test: "Write bytes then hand off within 16ms.",
          confidence: 0.99,
        },
      ],
      liveChecksNeeded: [],
      elapsedMs: 1200,
      usage: { inputTokens: 100, cachedInputTokens: 50, outputTokens: 20 },
    }
    const text = formatRepairPrompt(packet)
    expect(text).toContain("[ROVE VERIFY — BLOCK]")
    expect(text).toContain("Unflushed PTY buffer on handoff")
    expect(text).toContain("packages/rove-daemon/src/daemon/pty/pty-host.ts")
  })
})

describe("pickVerifierEngine and runVerifier", () => {
  test("auto-picks a heterogeneous engine different from the session writer", () => {
    const allInstalled = (cmd: string) => `/usr/local/bin/${cmd}`
    expect(pickVerifierEngine({ writerVendor: "claude", which: allInstalled })).toEqual({
      engine: "codex",
      heterogeneous: true,
    })
    expect(pickVerifierEngine({ writerVendor: "codex", which: allInstalled })).toEqual({
      engine: "claude",
      heterogeneous: true,
    })
    expect(pickVerifierEngine({ writerVendor: "antigravity", which: allInstalled })).toEqual({
      engine: "codex",
      heterogeneous: true,
    })
  })

  test("refuses same-engine verification unless --allow-same-engine is passed", () => {
    const onlyClaude = (cmd: string) => (cmd === "claude" ? "/usr/local/bin/claude" : null)
    expect(() => pickVerifierEngine({ writerVendor: "claude", which: onlyClaude })).toThrow(/heterogeneous/)
    expect(pickVerifierEngine({ writerVendor: "claude", allowSameEngine: true, which: onlyClaude })).toEqual({
      engine: "claude",
      heterogeneous: false,
    })
  })

  test("runVerifier parses Codex JSONL usage and structured output file", async () => {
    const sample: VerifyModelOutput = {
      verdict: "PASS",
      summary: "Clean diff.",
      rubric: [],
      findings: [],
    }
    const res = await runVerifier({
      engine: "codex",
      cwd: tmpdir(),
      prompt: "audit",
      runCommand: async ({ cmd, args }) => {
        expect(cmd).toBe("codex")
        expect(args).toContain("read-only")
        const outIdx = args.indexOf("-o")
        writeFileSync(args[outIdx + 1] as string, JSON.stringify(sample), "utf8")
        return {
          exitCode: 0,
          stdout: `${JSON.stringify({ type: "turn.completed", usage: { input_tokens: 1000, cached_input_tokens: 800, output_tokens: 120 } })}\n`,
          stderr: "",
          timedOut: false,
        }
      },
    })
    expect(res.output.verdict).toBe("PASS")
    expect(res.usage).toEqual({ inputTokens: 1000, cachedInputTokens: 800, outputTokens: 120 })
  })

  test("runVerifier parses Claude structured JSON envelope", async () => {
    const sample: VerifyModelOutput = {
      verdict: "WARN",
      summary: "Needs live check.",
      rubric: [],
      findings: [],
    }
    const res = await runVerifier({
      engine: "claude",
      cwd: tmpdir(),
      prompt: "audit",
      runCommand: async ({ cmd, args }) => {
        expect(cmd).toBe("claude")
        expect(args).toContain("--permission-mode")
        expect(args).toContain("plan")
        return {
          exitCode: 0,
          stdout: JSON.stringify({
            structured_output: sample,
            usage: { input_tokens: 500, cache_read_input_tokens: 300, output_tokens: 90 },
            modelUsage: { "claude-sonnet-5-5": {} },
          }),
          stderr: "",
          timedOut: false,
        }
      },
    })
    expect(res.output.verdict).toBe("WARN")
    expect(res.model).toBe("claude-sonnet-5-5")
    expect(res.usage).toEqual({ inputTokens: 500, cachedInputTokens: 300, outputTokens: 90 })
  })
})

describe("outcomes ledger", () => {
  test("appends, filters, and summarizes verification outcomes", () => {
    const dir = makeScratch("rove-outcomes-")
    const ledger = join(dir, "outcomes.jsonl")
    const basePacket = (verdict: VerifyEvidencePacket["verdict"], file: string): VerifyEvidencePacket => ({
      taskId: `task-${verdict}`,
      branch: "feat/x",
      baseRef: "origin/main",
      writerVendor: "claude",
      verifierVendor: "codex",
      verifierModel: "gpt-6.3-astra",
      risk: analyzeDiffRisk("", [{ path: file, added: 50, deleted: 5 }]),
      verdict,
      summary: "summary",
      rubric: [],
      findings:
        verdict === "BLOCK"
          ? [
              {
                severity: "high",
                title: "bug",
                file,
                symbol_or_line: "L1",
                mechanism: "m",
                minimal_test: "t",
                confidence: 0.95,
              },
            ]
          : [],
      topFindings: [],
      liveChecksNeeded: [],
      elapsedMs: 1000,
      usage: { inputTokens: 200, cachedInputTokens: 150, outputTokens: 40 },
    })

    appendOutcome(createOutcomeRecord(basePacket("BLOCK", "packages/rove-web/src/a.ts"), "/repo/one"), ledger)
    appendOutcome(createOutcomeRecord(basePacket("PASS", "packages/rove-web/src/b.ts"), "/repo/one"), ledger)
    appendOutcome(createOutcomeRecord(basePacket("PASS", "packages/rove-web/src/c.ts"), "/repo/two"), ledger)

    const repoOne = readOutcomes({ repo: "/repo/one" }, ledger)
    expect(repoOne).toHaveLength(2)
    const summary = summarizeOutcomes(repoOne)
    expect(summary.total).toBe(2)
    expect(summary.byVerdict).toEqual({ BLOCK: 1, PASS: 1 })
    expect(summary.byVendorPair["claude->codex"]).toEqual({ total: 2, blocks: 1, warns: 0, passes: 1 })
    expect(summary.topHotFiles).toEqual([{ file: "packages/rove-web/src/a.ts", count: 1 }])
    expect(summary.totalInputTokens).toBe(400)
  })
})
