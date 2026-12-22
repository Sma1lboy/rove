import { execFile } from "node:child_process"
import { promisify } from "node:util"
import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { linkedWorktree } from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import { distillGuards } from "@sma1lboy/rove-core/verify/distill.ts"
import { readOutcomes } from "@sma1lboy/rove-core/verify/outcomes.ts"
import {
  type BranchManifest,
  type BranchTarget,
  type SpeculativeCheckResult,
  detectBranchCollisions,
  extractBranchManifest,
  probeBatchSpeculativeMerge,
  probeMergeTree,
  runSpeculativeTreeCheck,
} from "@sma1lboy/rove-core/verify/speculative.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { promptlessTasks } from "../../review/list-filter.ts"
import { remoteIntegrate } from "../../review/remote-review.ts"
import { ApiError, type VerbContext } from "../../verbs/types.ts"
import { parseTaskIds } from "../batch-helpers.ts"
import { daemonOf, repoFilter } from "../handler-helpers.ts"

const execFileAsync = promisify(execFile)

interface SkippedTask {
  readonly taskId: string
  readonly reason: string
}

async function resolveIntegrationBase(repoRoot: string, override?: string): Promise<string> {
  if (override !== undefined) {
    const trimmed = override.trim()
    if (!trimmed) throw new ApiError("--base must be a non-empty git ref", "BAD_REF")
    try {
      await execFileAsync("git", ["rev-parse", "--verify", `${trimmed}^{commit}`], { cwd: repoRoot })
      return trimmed
    } catch {
      throw new ApiError(`base ref "${trimmed}" is not a valid commit in ${repoRoot}`, "BAD_REF")
    }
  }
  for (const ref of ["origin/main", "main", "HEAD"]) {
    try {
      await execFileAsync("git", ["rev-parse", "--verify", `${ref}^{commit}`], { cwd: repoRoot })
      return ref
    } catch {}
  }
  throw new ApiError("could not resolve a base ref; pass --base REF", "BAD_REF")
}

async function loadIntegrationTasks(
  ctx: VerbContext,
  daemon: DaemonRpc,
  idsFlag: string | undefined,
  repoFlag: string | undefined,
  groupFlag: string | undefined,
): Promise<SerializedTask[]> {
  if (idsFlag) {
    const ids = parseTaskIds(idsFlag)
    return Promise.all(
      ids.map(async (taskId) => (await daemon.request<{ task: SerializedTask }>("task.get", { taskId })).task),
    )
  }
  const tasks = await promptlessTasks(daemon)
  const filter = repoFlag
    ? await repoFilter(
        ctx.runtime,
        repoFlag,
        tasks.map((t) => t.repo),
      )
    : null
  return tasks.filter((t) => {
    if (t.archived) return false
    if (groupFlag && t.groupId !== groupFlag) return false
    if (filter && !filter.matches(t.repo)) return false
    return true
  })
}

function filterEligibleTasks(
  selectedTasks: readonly SerializedTask[],
  explicitIds: boolean,
): { eligible: SerializedTask[]; skippedTasks: SkippedTask[] } {
  const skippedTasks: SkippedTask[] = []
  const eligible: SerializedTask[] = []
  const seenWorktrees = new Set<string>()
  const ordered = [...selectedTasks].sort((a, b) => String(b.updatedAt ?? "").localeCompare(String(a.updatedAt ?? "")))
  for (const t of ordered) {
    if (!t.worktreePath) {
      skippedTasks.push({ taskId: t.id, reason: "no_worktree" })
      continue
    }
    if (linkedWorktree(t.worktreePath)) {
      skippedTasks.push({ taskId: t.id, reason: "remote_worktree" })
      continue
    }
    if (!explicitIds && (t.status === "done" || t.status === "canceled")) {
      skippedTasks.push({ taskId: t.id, reason: "finished" })
      continue
    }
    if (seenWorktrees.has(t.worktreePath)) {
      skippedTasks.push({ taskId: t.id, reason: "shared_worktree" })
      continue
    }
    seenWorktrees.add(t.worktreePath)
    eligible.push(t)
  }
  return { eligible, skippedTasks }
}

function pickPrimaryRepoTasks(
  eligible: readonly SerializedTask[],
  repoFlag: string | undefined,
  skippedTasks: SkippedTask[],
): { repoRoot: string; sameRepo: SerializedTask[] } {
  const repoCounts = new Map<string, number>()
  for (const t of eligible) repoCounts.set(t.repo, (repoCounts.get(t.repo) ?? 0) + 1)
  const repoRoot =
    repoFlag && repoCounts.has(repoFlag)
      ? repoFlag
      : ([...repoCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] as string)
  const sameRepo = eligible.filter((t) => {
    if (t.repo !== repoRoot) {
      skippedTasks.push({ taskId: t.id, reason: "different_repo" })
      return false
    }
    return true
  })
  return { repoRoot, sameRepo }
}

async function extractManifests(
  repoRoot: string,
  sameRepo: readonly SerializedTask[],
  baseRef: string,
  limit: number,
  skippedTasks: SkippedTask[],
): Promise<BranchManifest[]> {
  const targets: BranchTarget[] = sameRepo.map((t) => ({
    taskId: t.id,
    branch: t.branch ?? null,
    headRef: "HEAD",
    worktreePath: t.worktreePath ?? null,
  }))
  const manifests: BranchManifest[] = []
  for (const target of targets) {
    if (manifests.length >= limit) {
      skippedTasks.push({ taskId: target.taskId, reason: "over_limit" })
      continue
    }
    try {
      const m = await extractBranchManifest(repoRoot, target, baseRef)
      if (m.files.length === 0) {
        skippedTasks.push({ taskId: target.taskId, reason: "no_changes" })
        continue
      }
      manifests.push(m)
    } catch {
      skippedTasks.push({ taskId: target.taskId, reason: "unreadable_git_head" })
    }
  }
  return manifests
}

async function runIntegrationCheck(
  repoRoot: string,
  batch: { readonly treeOid: string | null; readonly baseOid: string },
  manifests: readonly BranchManifest[],
  checkCmd: string | undefined,
  timeoutSec: number,
): Promise<{
  check: SpeculativeCheckResult | null
  isolation: { taskId: string; ok: boolean; exitCode: number }[] | null
}> {
  if (!checkCmd || !batch.treeOid) return { check: null, isolation: null }
  const check = await runSpeculativeTreeCheck(repoRoot, batch.treeOid, checkCmd, timeoutSec * 1000)
  if (check.ok || manifests.length < 2) return { check, isolation: null }
  const isolation: { taskId: string; ok: boolean; exitCode: number }[] = []
  for (const m of manifests) {
    const single = await probeMergeTree(repoRoot, batch.baseOid, batch.baseOid, m.headOid)
    if (!single.mergeable || !single.treeOid) {
      isolation.push({ taskId: m.taskId, ok: false, exitCode: 1 })
      continue
    }
    const singleRes = await runSpeculativeTreeCheck(repoRoot, single.treeOid, checkCmd, timeoutSec * 1000)
    isolation.push({ taskId: m.taskId, ok: singleRes.ok, exitCode: singleRes.exitCode })
  }
  return { check, isolation }
}

export async function handleIntegrate(ctx: VerbContext): Promise<unknown> {
  const daemon = daemonOf(ctx)
  const { args } = ctx
  const idsFlag = args.str("task-ids")
  const repoFlag = args.path("repo")
  const groupFlag = args.str("group")
  const checkCmd = args.str("check")
  const timeoutSec = args.int("timeout") ?? 180
  const limit = args.int("limit") ?? 12

  if (!idsFlag && !repoFlag && !groupFlag) {
    throw new ApiError("integrate needs --task-ids id1,id2, --group GROUPID, or --repo PATH", "MISSING_TARGET")
  }

  const selectedTasks = await loadIntegrationTasks(ctx, daemon, idsFlag, repoFlag, groupFlag)
  if (idsFlag) {
    const forwarded = await remoteIntegrate(ctx, selectedTasks)
    if (forwarded) return forwarded
  }

  const { eligible, skippedTasks } = filterEligibleTasks(selectedTasks, Boolean(idsFlag))
  if (eligible.length === 0) {
    return {
      repo: repoFlag ?? null,
      baseRef: null,
      tasks: [],
      skippedTasks,
      fileOverlaps: [],
      semanticCollisions: [],
      pairs: [],
      batch: null,
      check: null,
    }
  }

  const { repoRoot, sameRepo } = pickPrimaryRepoTasks(eligible, repoFlag, skippedTasks)
  const baseRef = await resolveIntegrationBase(repoRoot, args.str("base"))
  const manifests = await extractManifests(repoRoot, sameRepo, baseRef, limit, skippedTasks)
  const { fileOverlaps, semanticCollisions } = detectBranchCollisions(manifests)
  const { pairs, batch } = await probeBatchSpeculativeMerge(repoRoot, baseRef, manifests)
  const { check, isolation } = await runIntegrationCheck(repoRoot, batch, manifests, checkCmd, timeoutSec)

  return {
    repo: repoRoot,
    baseRef,
    tasks: manifests,
    skippedTasks,
    fileOverlaps,
    semanticCollisions,
    pairs,
    batch,
    check,
    ...(isolation ? { isolation } : {}),
  }
}

export async function handleDistillGuards(ctx: VerbContext): Promise<unknown> {
  const repo = ctx.args.path("repo")
  const minCount = ctx.args.int("min-count") ?? 2
  const limit = ctx.args.int("limit") ?? 200
  const records = readOutcomes({ repo, limit })
  return distillGuards(records, minCount)
}
