import { execFileSync, spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { dirname } from "node:path"
import { appendOutcome, createOutcomeRecord, readOutcomes } from "@sma1lboy/rove-core/verify/outcomes.ts"
import { analyzeDiffRisk, parseNumstat } from "@sma1lboy/rove-core/verify/risk.ts"
import { buildVerifierPrompt, rankTopFindings } from "@sma1lboy/rove-core/verify/rubric.ts"
import { pickVerifierEngine, runVerifier } from "@sma1lboy/rove-core/verify/runner.ts"
import type { VerifyEvidencePacket, VerifyRiskLevel } from "@sma1lboy/rove-core/verify/types.ts"

export function writerOf(env: Record<string, string | undefined>) {
  if (env.ROVE_REVIEW_WRITER) return env.ROVE_REVIEW_WRITER
  if (env.CLAUDECODE && env.CODEX_THREAD_ID) return
  if (env.CODEX_THREAD_ID) return "codex"
  if (env.CLAUDECODE) return "claude"
  return env.AI_AGENT?.split("_")[0]?.replace(/^claude-code$/, "claude")
}

export function selected(level: VerifyRiskLevel, branch: string) {
  return level === "L2" || (level === "L1" && createHash("sha256").update(branch).digest().readUInt32BE() % 5 === 0)
}

type Options = {
  cwd: string
  base: string
  writer: string
  ledger?: string
  run?: typeof runVerifier
  which?: (name: string) => string | null
}
export async function review({ cwd, base, writer, ledger, run = runVerifier, which }: Options) {
  const git = (...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 })
  const repo = dirname(git("rev-parse", "--path-format=absolute", "--git-common-dir").trim())
  const branch = git("branch", "--show-current").trim()
  const head = git("rev-parse", "HEAD").trim()
  const baseRef = git("merge-base", base, head).trim()
  const diff = (flag: string) => git("diff", "--no-ext-diff", "--no-textconv", flag, baseRef, head)
  const diffText = diff("--no-color")
  const risk = analyzeDiffRisk(diffText, parseNumstat(diff("--numstat")))
  const label = `Review ${risk.level} ${head.slice(0, 10)}`
  if (!branch || git("status", "--porcelain").trim()) return `${label} skipped: need a clean branch`
  const taskId = `pre-pr:${branch}`
  const prior = readOutcomes({ repo, taskId, limit: 0 }, ledger).find(
    (r) => r.head === head && r.baseRef === baseRef && r.writerVendor === writer,
  )
  if (prior)
    return [
      `${label} cached ${prior.verdict} ${prior.id}`,
      ...rankTopFindings(prior.findings ?? []).map((f) => JSON.stringify([f.file, f.title, f.minimal_test])),
    ].join("\n")
  const packet: VerifyEvidencePacket = {
    taskId,
    branch,
    baseRef,
    writerVendor: writer,
    verifierVendor: null,
    verifierModel: null,
    risk,
    verdict: "SKIPPED",
    skippedReason: risk.level === "L0" ? "low_risk" : "sampled_out",
    summary: "Outside risk sample",
    rubric: [],
    findings: [],
    topFindings: [],
    liveChecksNeeded: [],
    elapsedMs: 0,
    usage: { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 },
  }
  let result = packet
  if (selected(risk.level, branch)) {
    const { engine } = pickVerifierEngine({ writerVendor: writer, which })
    console.log(`${label} ${writer} → ${engine} (advisory)`)
    const prompt = buildVerifierPrompt({
      taskTitle: git("log", "-1", "--format=%s", head).trim(),
      branch,
      baseRef,
      diffStat: diff("--stat"),
      diffText,
      risk,
    })
    const runInput = { cwd, engine, prompt, timeoutMs: 300000 }
    const response = run === runVerifier ? await reviewInWorkspace(runInput, head, risk.level) : await run(runInput)
    const { output, usage, model, elapsedMs } = response
    if (!["PASS", "WARN", "BLOCK"].includes(output.verdict)) throw Error("Invalid review verdict")
    result = {
      ...packet,
      ...output,
      sessions: response.sessions,
      decisions: response.decisions,
      candidates: response.candidates,
      skippedReason: undefined,
      verifierVendor: engine,
      verifierModel: model,
      elapsedMs,
      usage,
      topFindings: rankTopFindings(output.findings),
      liveChecksNeeded: output.rubric.filter((r) => r.status === "NEEDS_LIVE_CHECK"),
    }
  }
  if (git("rev-parse", "HEAD").trim() !== head || git("status", "--porcelain").trim())
    return `${label} stale: rerun on the final commit`
  const record = { ...createOutcomeRecord(result, repo), head, findings: result.findings }
  appendOutcome(record, ledger)
  const details = result.topFindings.map((f) => JSON.stringify([f.file, f.title, f.minimal_test])).join("\n")
  return [`${label} ${result.verdict} ${record.id}`, details].filter(Boolean).join("\n")
}

async function reviewInWorkspace(input: Parameters<typeof runVerifier>[0], head: string, level: VerifyRiskLevel) {
  const { connectIfRunning } = await import("@sma1lboy/rove-daemon/client/daemon-process.ts")
  const client = await connectIfRunning()
  if (client) {
    try {
      const { tasks } = await client.request<{
        tasks: import("@sma1lboy/rove-daemon/daemon/contracts/protocol.ts").SerializedTask[]
      }>("task.list", {})
      const owners = tasks.filter((t) => t.worktreePath === input.cwd && !t.archived && !t.sharesWorkspaceOf)
      if (owners.length > 1) throw Error("Ambiguous session owner. Run verify with an explicit task ID.")
      if (owners.length === 1) {
        const { visibleReview } = await import("@sma1lboy/rove-api/cli/api/review/review-sessions.ts")
        return await visibleReview(
          {
            client,
            parent: owners[0].id,
            head,
            level,
            onChild: (s) => console.log("Review session", s.role, s.taskId),
          },
          input,
        )
      }
    } finally {
      client.close()
    }
  }
  console.warn("No managed session for this checkout. Running standalone review.")
  return runVerifier(input)
}

if (import.meta.main) {
  const writer = writerOf(process.env)
  if (!writer) console.log("Review skipped: set ROVE_REVIEW_WRITER to identify the writer")
  else {
    process.env.ROVE_PRE_PR_REVIEW = "off"
    const feedback = spawnSync(process.execPath, ["packages/rove/scripts/review-feedback.ts", "sync"], {
      timeout: 15000,
      stdio: "ignore",
    })
    if (feedback.status !== 0) console.warn("Hosted feedback unavailable. Review continues locally.")
    try {
      console.log(await review({ cwd: process.cwd(), base: process.argv[2] ?? "origin/main", writer }))
    } catch (error) {
      console.warn(
        "Review unavailable (advisory):",
        error instanceof Error ? error.message.split("\n")[0] : "unknown error",
      )
    }
  }
}
