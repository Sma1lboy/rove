import { execFile } from "node:child_process"
import { copyFileSync, existsSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { setTimeout as delay } from "node:timers/promises"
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
import { VERIFY_ENGINES, type VerifierRunResult, pickVerifierEngine } from "@sma1lboy/rove-core/verify/runner.ts"
import type { VerifyEngineId, VerifyEvidencePacket, VerifyUsage } from "@sma1lboy/rove-core/verify/types.ts"
import type { Delivery } from "@sma1lboy/rove-daemon/daemon/contracts/delivery-contracts.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { refuseSshSession } from "@sma1lboy/rove-daemon/ssh-session.ts"
import { type TaskRepoView, taskRepos } from "@sma1lboy/rove-daemon/task-tree.ts"
import { remoteVerify } from "../../review/remote-review.ts"
import { visibleReview } from "../../review/review-sessions.ts"
import { VerbArgs } from "../../verbs/flags.ts"
import { ApiError, type VerbContext } from "../../verbs/types.ts"
import { SEND_VERB } from "../../verbs/verb-send.ts"
import { daemonOf } from "../handler-helpers.ts"
import { send } from "./handlers-tasks.ts"

const execFileAsync = promisify(execFile)
const MAX_DIFF_BUFFER = 32 * 1024 * 1024
const EMPTY_USAGE: VerifyUsage = { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 }

async function gitIn(cwd: string, args: readonly string[], env?: NodeJS.ProcessEnv): Promise<string> {
  const { stdout } = await execFileAsync("git", [...args], { cwd, env, maxBuffer: MAX_DIFF_BUFFER })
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
  refuseSshSession(task, "verify")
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

function skippedVerifyPacket(
  task: { id: string; branch?: string },
  baseRef: string,
  writerVendor: string,
  risk: VerifyEvidencePacket["risk"],
  skippedReason: NonNullable<VerifyEvidencePacket["skippedReason"]>,
  summary: string,
): VerifyEvidencePacket {
  return {
    taskId: task.id,
    branch: task.branch ?? null,
    baseRef,
    writerVendor,
    verifierVendor: null,
    verifierModel: null,
    risk,
    verdict: "SKIPPED",
    skippedReason,
    summary,
    rubric: [],
    findings: [],
    topFindings: [],
    liveChecksNeeded: [],
    elapsedMs: 0,
    usage: EMPTY_USAGE,
  }
}

function selectVerifierEngine(
  writerVendor: string,
  requested: VerifyEngineId | undefined,
  allowSameEngine: boolean,
): { engine: VerifyEngineId; heterogeneous: boolean } {
  try {
    return pickVerifierEngine({ writerVendor, requested, allowSameEngine })
  } catch (err) {
    throw new ApiError(err instanceof Error ? err.message : String(err), "VERIFIER_UNAVAILABLE")
  }
}

async function runVisibleReview(
  ctx: VerbContext,
  session: SerializedTask,
  task: SerializedTask & TaskRepoView,
  head: string | undefined,
  engine: VerifyEngineId,
  model: string | undefined,
  prompt: string,
  timeoutSec: number,
  ifRisky: boolean,
  riskLevel: VerifyEvidencePacket["risk"]["level"],
  followup: boolean,
): Promise<VerifierRunResult> {
  try {
    const previous =
      head && readOutcomes({ repo: task.repo, taskId: task.id, limit: 0 }).findLast((row) => row.sessions?.length)
    return await visibleReview(
      {
        client: daemonOf(ctx),
        parent: session.id,
        head: head ?? "working tree",
        level: ifRisky ? riskLevel : "L2",
        followup: followup || !!(previous && previous.head !== head),
      },
      {
        engine,
        model,
        cwd: task.worktreePath,
        prompt,
        timeoutMs: timeoutSec * 1000,
      },
    )
  } catch (err) {
    throw new ApiError(err instanceof Error ? err.message : String(err), "VERIFIER_FAILED")
  }
}

function buildVerifyPacket(
  task: { id: string; branch?: string },
  baseRef: string,
  writerVendor: string,
  verifierVendor: VerifyEngineId,
  risk: VerifyEvidencePacket["risk"],
  runRes: VerifierRunResult,
): VerifyEvidencePacket {
  return {
    taskId: task.id,
    branch: task.branch ?? null,
    baseRef,
    writerVendor,
    verifierVendor,
    verifierModel: runRes.model,
    risk,
    verdict: runRes.output.verdict,
    summary: runRes.output.summary,
    rubric: runRes.output.rubric,
    findings: runRes.output.findings,
    topFindings: rankTopFindings(runRes.output.findings, 3),
    liveChecksNeeded: runRes.output.rubric.filter((r) => r.status === "NEEDS_LIVE_CHECK"),
    elapsedMs: runRes.elapsedMs,
    usage: runRes.usage,
    sessions: runRes.sessions,
    decisions: runRes.decisions,
    candidates: runRes.candidates,
  }
}

async function awaitRepairAndRecheck(
  ctx: VerbContext,
  session: SerializedTask,
  repo: TaskRepoView,
  baseRef: string,
  worktreePath: string,
  head: string | undefined,
  result: VerifyEvidencePacket & { outcomeId: string },
  timeoutSec: number,
): Promise<Record<string, unknown>> {
  try {
    const deadline = Date.now() + timeoutSec * 1000
    while (Date.now() < deadline) {
      const { deliveries } = await daemonOf(ctx).request<{ deliveries: Delivery[] }>("delivery.list", {
        taskId: session.id,
      })
      const delivery = deliveries.find((d) => d.id === result.repairDeliveryId)
      if (delivery?.status === "reported" && delivery.report?.outcome === "done") {
        const next = (await gitIn(worktreePath, ["rev-parse", "HEAD"])).trim()
        if (head === next || (await gitIn(worktreePath, ["status", "--porcelain"])).trim())
          return { ...result, repairStatus: "no_clean_revision" }
        return { ...result, repairStatus: "reported", reReview: await verifyRepo(ctx, session, repo, baseRef, true) }
      }
      if (delivery?.status !== "awaiting") return { ...result, repairStatus: delivery?.status ?? "unavailable" }
      await delay(Math.min(1500, Math.max(0, deadline - Date.now())))
    }
    return { ...result, repairStatus: "pending" }
  } catch (error) {
    return {
      ...result,
      repairStatus: "recheck_failed",
      repairError: error instanceof Error ? error.message : String(error),
    }
  }
}

function dryRunVerifySummary(
  task: { id: string; branch?: string },
  baseRef: string,
  writerVendor: string,
  picked: { engine: VerifyEngineId; heterogeneous: boolean },
  model: string | undefined,
  risk: VerifyEvidencePacket["risk"],
  promptChars: number,
  ifRisky: boolean,
) {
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
    promptChars,
    reviewerCount: !ifRisky || risk.level === "L2" ? 3 : 1,
  }
}

async function assertReviewNotStale(worktreePath: string, head: string | undefined, packet: VerifyEvidencePacket) {
  if (!head) return
  if (
    (await gitIn(worktreePath, ["rev-parse", "HEAD"])).trim() !== head ||
    (await gitIn(worktreePath, ["status", "--porcelain"])).trim()
  ) {
    throw new ApiError("Branch changed during review. Retry verify.", "VERIFY_STALE", { sessions: packet.sessions })
  }
}

async function verifyRepo(
  ctx: VerbContext,
  session: SerializedTask,
  repo: TaskRepoView,
  baseRef: string,
  followup = false,
): Promise<VerifyEvidencePacket | Record<string, unknown>> {
  const task = { ...session, ...repo }
  const writerVendor = task.vendor ?? "unknown"
  const head = (await gitIn(task.worktreePath, ["status", "--porcelain"])).trim()
    ? undefined
    : (await gitIn(task.worktreePath, ["rev-parse", "HEAD"])).trim()
  const { numstat, stat, diff } = await collectWorktreeDiff(task.worktreePath, baseRef)
  const risk = analyzeDiffRisk(diff, parseNumstat(numstat))
  const ifRisky = !followup && ctx.args.bool("if-risky") === true
  const dryRun = ctx.args.bool("dry-run") === true
  const repair = !followup && ctx.args.bool("repair") === true
  const model = ctx.args.str("model")
  const timeoutSec = ctx.args.int("timeout") ?? 180

  if (ctx.args.bool("risk-only") === true) {
    return { taskId: task.id, branch: task.branch ?? null, baseRef, writerVendor, risk }
  }
  if (risk.filesChanged === 0) {
    return skippedVerifyPacket(task, baseRef, writerVendor, risk, "empty_diff", `No changes relative to ${baseRef}.`)
  }
  if (ifRisky && !risk.shouldVerify) {
    const skipped = skippedVerifyPacket(
      task,
      baseRef,
      writerVendor,
      risk,
      "low_risk",
      `Skipped verifier because diff is L0 low-risk (${risk.filesChanged} files, +${risk.insertions}/-${risk.deletions}).`,
    )
    if (dryRun) return { dryRun: true, ...skipped }
    const record = createOutcomeRecord(skipped, task.repo)
    appendOutcome({ ...record, head })
    return { ...skipped, outcomeId: record.id }
  }

  const picked = selectVerifierEngine(
    writerVendor,
    parseRequestedEngine(ctx.args.str("engine")),
    ctx.args.bool("allow-same-engine") === true,
  )
  const prompt = buildVerifierPrompt({
    taskTitle: task.title,
    branch: task.branch ?? null,
    baseRef,
    diffStat: stat,
    diffText: diff,
    risk,
  })
  if (dryRun) {
    return dryRunVerifySummary(task, baseRef, writerVendor, picked, model, risk, prompt.length, ifRisky)
  }

  const runRes = await runVisibleReview(
    ctx,
    session,
    task,
    head,
    picked.engine,
    model,
    prompt,
    timeoutSec,
    ifRisky,
    risk.level,
    followup,
  )
  let packet = buildVerifyPacket(task, baseRef, writerVendor, picked.engine, risk, runRes)
  await assertReviewNotStale(task.worktreePath, head, packet)
  if (repair && packet.verdict === "BLOCK" && packet.topFindings.length > 0) {
    const repairPrompt = session.extraRepos?.length
      ? `Repository: ${repo.name} (${repo.worktreePath})\n${formatRepairPrompt(packet)}`
      : formatRepairPrompt(packet)
    packet = await requestRepair(ctx, packet, repairPrompt)
  }

  const record = createOutcomeRecord(packet, task.repo)
  appendOutcome({ ...record, head })
  const result = { ...packet, outcomeId: record.id }
  if (
    !packet.repairDeliveryId ||
    session.extraRepos?.length ||
    session.id === process.env.ROVE_TASK_ID ||
    ctx.caller.forwarded
  )
    return result
  return awaitRepairAndRecheck(ctx, session, repo, baseRef, task.worktreePath, head, result, timeoutSec)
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
  const limit = ctx.args.nonNegativeInt("limit") ?? 50
  const records = readOutcomes({ repo, taskId, verdict, writerVendor, verifierVendor, limit })
  return {
    summary: summarizeOutcomes(records),
    records,
  }
}
