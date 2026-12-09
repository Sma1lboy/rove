import { execFile } from "node:child_process"
import { copyFileSync, existsSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { promisify } from "node:util"
import { linkedWorktree } from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import {
  appendOutcome,
  createOutcomeRecord,
  readOutcomes,
  summarizeOutcomes,
} from "@sma1lboy/rove-core/verify/outcomes.ts"
import { analyzeDiffRisk, parseNumstat } from "@sma1lboy/rove-core/verify/risk.ts"
import { buildVerifierPrompt, formatRepairPrompt, rankTopFindings } from "@sma1lboy/rove-core/verify/rubric.ts"
import { VERIFY_ENGINES, pickVerifierEngine, runVerifier } from "@sma1lboy/rove-core/verify/runner.ts"
import type { VerifyEngineId, VerifyEvidencePacket, VerifyUsage } from "@sma1lboy/rove-core/verify/types.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/protocol"
import { VerbArgs } from "./flags.ts"
import { daemonOf } from "./handler-helpers.ts"
import { send } from "./handlers-tasks.ts"
import { ApiError, type VerbContext } from "./types.ts"
import { SEND_VERB } from "./verb-send.ts"

const execFileAsync = promisify(execFile)
const MAX_DIFF_BUFFER = 32 * 1024 * 1024
const EMPTY_USAGE: VerifyUsage = { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 }

async function gitIn(cwd: string, args: readonly string[], env?: NodeJS.ProcessEnv): Promise<string> {
  const { stdout } = await execFileAsync("git", [...args], { cwd, env, maxBuffer: MAX_DIFF_BUFFER })
  return stdout
}

async function resolveBaseRef(cwd: string, task: SerializedTask, override?: string): Promise<string> {
  if (override !== undefined) {
    const trimmed = override.trim()
    if (!trimmed) throw new ApiError("--base must be a non-empty git ref", "BAD_REF")
    try {
      await gitIn(cwd, ["rev-parse", "--verify", `${trimmed}^{commit}`])
      return trimmed
    } catch {
      throw new ApiError(`base ref "${trimmed}" is not a valid commit in ${cwd}`, "BAD_REF")
    }
  }
  const candidates = [task.prStatus?.baseRef, task.baseRef, "origin/main", "main", "HEAD~1"].filter((v): v is string =>
    Boolean(v?.trim()),
  )
  for (const ref of candidates) {
    try {
      await gitIn(cwd, ["rev-parse", "--verify", `${ref}^{commit}`])
      return ref
    } catch {}
  }
  throw new ApiError("could not resolve a base ref for diff comparison; pass --base REF", "BAD_REF")
}

async function resolveDiffTarget(cwd: string, baseRef: string): Promise<string> {
  try {
    const mergeBase = (await gitIn(cwd, ["merge-base", baseRef, "HEAD"])).trim()
    if (mergeBase) return mergeBase
  } catch {}
  return baseRef
}

async function withUntrackedIndexed<T>(cwd: string, run: (env: NodeJS.ProcessEnv) => Promise<T>): Promise<T> {
  const scratch = mkdtempSync(join(tmpdir(), "rove-verify-index-"))
  try {
    const scratchIndex = join(scratch, "index")
    const sessionIndex = resolve(cwd, (await gitIn(cwd, ["rev-parse", "--git-path", "index"])).trim())
    if (existsSync(sessionIndex)) copyFileSync(sessionIndex, scratchIndex)
    const env = { ...process.env, GIT_INDEX_FILE: scratchIndex }
    await gitIn(cwd, ["add", "--all"], env)
    return await run(env)
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

async function collectWorktreeDiff(
  cwd: string,
  baseRef: string,
): Promise<{ numstat: string; stat: string; diff: string }> {
  const target = await resolveDiffTarget(cwd, baseRef)
  return withUntrackedIndexed(cwd, async (env) => {
    const [numstat, stat, diff] = await Promise.all([
      gitIn(cwd, ["diff", "--cached", "--numstat", target], env),
      gitIn(cwd, ["diff", "--cached", "--stat", target], env),
      gitIn(cwd, ["diff", "--cached", "--no-color", target], env),
    ])
    return { numstat, stat: stat.trim(), diff }
  })
}

function parseRequestedEngine(raw: string | undefined): VerifyEngineId | undefined {
  if (!raw) return undefined
  if ((VERIFY_ENGINES as readonly string[]).includes(raw)) return raw as VerifyEngineId
  throw new ApiError(`--engine must be one of: ${VERIFY_ENGINES.join(", ")}`, "BAD_FLAG")
}

export async function handleVerify(ctx: VerbContext): Promise<unknown> {
  const daemon = daemonOf(ctx)
  const taskId = ctx.args.require("task-id")
  const { task } = await daemon.request<{ task: SerializedTask }>("task.get", { taskId })
  if (!task.worktreePath) {
    throw new ApiError(`task ${taskId} has no worktree yet`, "NO_WORKTREE", {
      hint: "materialize it first",
      nextCommandArgs: ["api", "ensure-worktree", "--task-id", taskId],
    })
  }
  const remoteLink = linkedWorktree(task.worktreePath)
  if (remoteLink) {
    throw new ApiError(
      `task ${taskId} has its worktree on remote machine "${remoteLink.machine}"; run verify with --machine ${remoteLink.machine}`,
      "REMOTE_WORKTREE_UNSUPPORTED",
    )
  }

  const baseRef = await resolveBaseRef(task.worktreePath, task, ctx.args.str("base"))
  const writerVendor = task.vendor ?? "unknown"
  const uncoveredExtraRepos = (task.extraRepos ?? []).map((r) => r.repo)
  const { numstat, stat, diff } = await collectWorktreeDiff(task.worktreePath, baseRef)
  const risk = analyzeDiffRisk(diff, parseNumstat(numstat))
  const riskOnly = ctx.args.bool("risk-only") === true
  const ifRisky = ctx.args.bool("if-risky") === true
  const dryRun = ctx.args.bool("dry-run") === true
  const repair = ctx.args.bool("repair") === true
  const allowSameEngine = ctx.args.bool("allow-same-engine") === true
  const requestedEngine = parseRequestedEngine(ctx.args.str("engine"))
  const model = ctx.args.str("model")
  const timeoutSec = ctx.args.int("timeout") ?? 180

  if (riskOnly) {
    return {
      taskId: task.id,
      branch: task.branch ?? null,
      baseRef,
      writerVendor,
      risk,
      ...(uncoveredExtraRepos.length > 0 ? { uncoveredExtraRepos } : {}),
    }
  }

  if (risk.filesChanged === 0 && uncoveredExtraRepos.length === 0) {
    return {
      taskId: task.id,
      branch: task.branch ?? null,
      baseRef,
      writerVendor,
      verifierVendor: null,
      verifierModel: null,
      risk,
      verdict: "SKIPPED",
      skippedReason: "empty_diff",
      summary: `No changes relative to ${baseRef}.`,
      rubric: [],
      findings: [],
      topFindings: [],
      liveChecksNeeded: [],
      elapsedMs: 0,
      usage: EMPTY_USAGE,
    } satisfies VerifyEvidencePacket
  }

  if (ifRisky && !risk.shouldVerify && uncoveredExtraRepos.length === 0) {
    const skipped: VerifyEvidencePacket = {
      taskId: task.id,
      branch: task.branch ?? null,
      baseRef,
      writerVendor,
      verifierVendor: null,
      verifierModel: null,
      risk,
      verdict: "SKIPPED",
      skippedReason: "low_risk",
      summary: `Skipped verifier because diff is L0 low-risk (${risk.filesChanged} files, +${risk.insertions}/-${risk.deletions}).`,
      rubric: [],
      findings: [],
      topFindings: [],
      liveChecksNeeded: [],
      elapsedMs: 0,
      usage: EMPTY_USAGE,
    }
    if (dryRun) return { dryRun: true, ...skipped }
    const record = createOutcomeRecord(skipped, task.repo)
    appendOutcome(record)
    return { ...skipped, outcomeId: record.id }
  }

  let picked: { engine: VerifyEngineId; heterogeneous: boolean }
  try {
    picked = pickVerifierEngine({
      writerVendor,
      requested: requestedEngine,
      allowSameEngine,
    })
  } catch (err) {
    throw new ApiError(err instanceof Error ? err.message : String(err), "VERIFIER_UNAVAILABLE")
  }

  const prompt = buildVerifierPrompt({
    taskTitle: task.title,
    branch: task.branch ?? null,
    baseRef,
    diffStat: stat,
    diffText: diff,
    risk,
  })

  if (dryRun) {
    return {
      dryRun: true,
      taskId: task.id,
      branch: task.branch ?? null,
      baseRef,
      writerVendor,
      verifierVendor: picked.engine,
      heterogeneous: picked.heterogeneous,
      verifierModel: model ?? null,
      risk,
      promptChars: prompt.length,
    }
  }

  let runRes: Awaited<ReturnType<typeof runVerifier>>
  try {
    runRes = await runVerifier({
      engine: picked.engine,
      model,
      cwd: task.worktreePath,
      prompt,
      timeoutMs: timeoutSec * 1000,
    })
  } catch (err) {
    throw new ApiError(err instanceof Error ? err.message : String(err), "VERIFIER_FAILED")
  }

  const topFindings = rankTopFindings(runRes.output.findings, 3)
  const liveChecksNeeded = runRes.output.rubric.filter((r) => r.status === "NEEDS_LIVE_CHECK")
  let packet: VerifyEvidencePacket = {
    taskId: task.id,
    branch: task.branch ?? null,
    baseRef,
    writerVendor,
    verifierVendor: picked.engine,
    verifierModel: runRes.model,
    risk,
    verdict: runRes.output.verdict,
    summary: runRes.output.summary,
    rubric: runRes.output.rubric,
    findings: runRes.output.findings,
    topFindings,
    liveChecksNeeded,
    elapsedMs: runRes.elapsedMs,
    usage: runRes.usage,
    ...(uncoveredExtraRepos.length > 0 ? { uncoveredExtraRepos } : {}),
  }

  if (repair && packet.verdict === "BLOCK" && topFindings.length > 0) {
    const repairPrompt = formatRepairPrompt(packet)
    const repairCtx: VerbContext = {
      ...ctx,
      args: new VerbArgs(
        SEND_VERB,
        new Map([
          ["task-id", task.id],
          ["prompt", repairPrompt],
          ["expect-report", "true"],
          ["plain", "true"],
        ]),
        ctx.caller,
      ),
    }
    try {
      const sendRes = (await send(repairCtx)) as { deliveryId?: string }
      packet = {
        ...packet,
        repairSent: true,
        repairDeliveryId: sendRes?.deliveryId ?? null,
      }
    } catch (err) {
      packet = {
        ...packet,
        repairSent: false,
        repairDeliveryId: null,
        repairError: err instanceof Error ? err.message : String(err),
      }
    }
  }

  const record = createOutcomeRecord(packet, task.repo)
  appendOutcome(record)
  return { ...packet, outcomeId: record.id }
}

export async function handleOutcomes(ctx: VerbContext): Promise<unknown> {
  const repo = ctx.args.path("repo")
  const taskId = ctx.args.str("task-id")
  const verdict = ctx.args.str("verdict")
  const writerVendor = ctx.args.str("writer")
  const verifierVendor = ctx.args.str("verifier")
  const limit = ctx.args.int("limit") ?? 50
  const records = readOutcomes({ repo, taskId, verdict, writerVendor, verifierVendor, limit })
  return {
    summary: summarizeOutcomes(records),
    records,
  }
}
