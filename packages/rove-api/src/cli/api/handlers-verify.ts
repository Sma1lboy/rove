import { execFile } from "node:child_process"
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
import { type TaskRepoView, taskRepos } from "@sma1lboy/rove-daemon/task-tree"
import { VerbArgs } from "./flags.ts"
import { daemonOf } from "./handler-helpers.ts"
import { send } from "./handlers-tasks.ts"
import { remoteVerify } from "./remote-review.ts"
import { ApiError, type VerbContext } from "./types.ts"
import { SEND_VERB } from "./verb-send.ts"

const execFileAsync = promisify(execFile)
const MAX_DIFF_BUFFER = 32 * 1024 * 1024
const EMPTY_USAGE: VerifyUsage = { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 }

async function gitIn(cwd: string, args: readonly string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", [...args], { cwd, maxBuffer: MAX_DIFF_BUFFER })
  return stdout
}

async function resolveBaseRef(cwd: string, task: TaskRepoView, override?: string): Promise<string> {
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

async function collectWorktreeDiff(
  cwd: string,
  baseRef: string,
): Promise<{ numstat: string; stat: string; diff: string }> {
  const target = await resolveDiffTarget(cwd, baseRef)
  const [numstat, stat, diff] = await Promise.all([
    gitIn(cwd, ["diff", "--numstat", target]),
    gitIn(cwd, ["diff", "--stat", target]),
    gitIn(cwd, ["diff", "--no-color", target]),
  ])
  return { numstat, stat: stat.trim(), diff }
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
  const forwarded = await remoteVerify(ctx, task)
  if (forwarded) {
    const packet = forwarded as unknown as VerifyEvidencePacket
    if (ctx.args.bool("repair") && packet.verdict === "BLOCK" && packet.topFindings?.length)
      return requestRepair(ctx, packet, formatRepairPrompt(packet))
    return forwarded
  }
  const repos = taskRepos(task)
  const prepared = []
  for (const repo of repos) {
    if (!repo.worktreePath)
      throw new ApiError(`task ${taskId} has no worktree for ${repo.name}`, "NO_WORKTREE", {
        hint: "materialize it first",
        nextCommandArgs: ["api", "ensure-worktree", "--task-id", taskId],
      })
    const remote = linkedWorktree(repo.worktreePath)
    if (remote)
      throw new ApiError(
        `Repository ${repo.name} is on remote machine "${remote.machine}"; run verify with --machine ${remote.machine}`,
        "REMOTE_WORKTREE_UNSUPPORTED",
      )
    const baseRef = await resolveBaseRef(repo.worktreePath, repo, repo.primary ? ctx.args.str("base") : undefined)
    prepared.push({ repo, baseRef })
  }
  const results = []
  for (const { repo, baseRef } of prepared) {
    const result = await verifyRepo(ctx, task, repo, baseRef)
    if (repos.length === 1) return result
    results.push({ name: repo.name, repo: repo.repo, ...result })
  }
  const verdicts = results.map((row) => ("verdict" in row ? row.verdict : undefined))
  const verdict = verdicts.includes(undefined)
    ? undefined
    : (["BLOCK", "WARN", "PASS", "SKIPPED"] as const).find((v) => verdicts.includes(v))
  return { taskId, ...(verdict ? { verdict } : {}), repos: results }
}

async function verifyRepo(ctx: VerbContext, session: SerializedTask, repo: TaskRepoView, baseRef: string) {
  const task = { ...session, ...repo }
  const writerVendor = task.vendor ?? "unknown"
  const head = (await gitIn(task.worktreePath, ["status", "--porcelain"])).trim()
    ? undefined
    : (await gitIn(task.worktreePath, ["rev-parse", "HEAD"])).trim()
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
    }
  }

  if (risk.filesChanged === 0) {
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

  if (ifRisky && !risk.shouldVerify) {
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
    appendOutcome({ ...record, head })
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
  }

  if (repair && packet.verdict === "BLOCK" && topFindings.length > 0) {
    const repairPrompt = session.extraRepos?.length
      ? `Repository: ${repo.name} (${repo.worktreePath})\n${formatRepairPrompt(packet)}`
      : formatRepairPrompt(packet)
    packet = await requestRepair(ctx, packet, repairPrompt)
  }

  const record = createOutcomeRecord(packet, task.repo)
  appendOutcome({ ...record, head })
  return { ...packet, outcomeId: record.id }
}

async function requestRepair(ctx: VerbContext, packet: VerifyEvidencePacket, repairPrompt: string) {
  const repairCtx: VerbContext = {
    ...ctx,
    args: new VerbArgs(
      SEND_VERB,
      new Map([
        ["task-id", packet.taskId],
        ["prompt", repairPrompt],
        ["expect-report", "true"],
        ["plain", "true"],
      ]),
      ctx.caller,
    ),
  }
  try {
    const sendRes = (await send(repairCtx)) as { deliveryId?: string }
    return {
      ...packet,
      repairSent: true,
      repairDeliveryId: sendRes?.deliveryId ?? null,
    }
  } catch (err) {
    return {
      ...packet,
      repairSent: false,
      repairDeliveryId: null,
      repairError: err instanceof Error ? err.message : String(err),
    }
  }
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
