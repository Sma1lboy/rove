import type {
  Task,
  TaskDeletionState,
  TaskDispatcher,
  TaskExtraRepo,
  TaskLinkedWorkItem,
  TaskPRStatus,
  TaskProgress,
  TaskQuotaResumeState,
  TaskRoutineLink,
  TaskScheduledStart,
  TaskSessionPr,
  TaskStatus,
  TaskWorkerReport,
  TaskWorkspace,
} from "@sma1lboy/rove-core/types/task.ts"
import { toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { coerceVendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { coerceAutoFix } from "@sma1lboy/rove-daemon/auto-fix-ci.ts"
import { SESSION_PR_CAP, canonicalPrUrl } from "@sma1lboy/rove-daemon/daemon/pr/session-prs.ts"
import { pathSyntax, samePath } from "@sma1lboy/rove-daemon/path-identity.ts"
import { MAX_NOTES, coerceTodos } from "@sma1lboy/rove-daemon/task-notes.ts"
import { MULTI_REPO_CAP, REPO_NAME_RE, coerceDispatcherGroup } from "@sma1lboy/rove-daemon/task-tree.ts"
import { isWorkspaceBackendId } from "@sma1lboy/rove-daemon/workspace.ts"

export function coerceTask(value: unknown): Task | null {
  if (!value || typeof value !== "object") return null
  const v = value as Record<string, unknown>
  if (
    typeof v.id !== "string" ||
    typeof v.title !== "string" ||
    typeof v.repo !== "string" ||
    typeof v.branch !== "string" ||
    typeof v.worktreePath !== "string" ||
    typeof v.status !== "string" ||
    typeof v.createdAt !== "string" ||
    typeof v.updatedAt !== "string"
  ) {
    return null
  }
  if (!isTaskStatus(v.status)) return null

  const fromProjectRow = v.kind === "main" || v.fromProjectRow === true
  const kind: Task["kind"] = v.kind === "main" || v.kind === "dir" ? "dir" : "task"
  const noProject = kind === "dir" && (v.noProject === true || v.scratch === true)
  const deletion = coerceDeletion(v.deletion)
  const quotaResume = coerceQuotaResume(v.quotaResume)
  const scheduledStart = coerceScheduledStart(v.scheduledStart)
  const linkedWorkItem = coerceLinkedWorkItem(v.linkedWorkItem)
  const dispatcher = coerceDispatcher(v.dispatcher)
  const lineage = coerceLineage(v)
  const routine = coerceRoutine(v.routine)
  const extraRepos = coerceExtraRepos(v.extraRepos, v.repo)
  const workspace = coerceWorkspace(v.workspace)
  const sessionPrs = coerceSessionPrs(v.sessionPrs)
  const todos = coerceTodos(v.todos)
  const autoFixCi = coerceAutoFix(v.autoFixCi)

  const report = coerceWorkerReport(v.report)
  const progress = coerceProgress(v.progress)
  return {
    id: toTaskId(v.id),
    title: v.title,
    repo: v.repo,
    branch: v.branch,
    worktreePath: v.worktreePath,
    status: v.status,
    pinned: typeof v.pinned === "boolean" ? v.pinned : false,
    ...(v.kept === true ? { kept: true } : {}),
    ...(typeof v.notes === "string" && v.notes.length > 0 ? { notes: v.notes.slice(0, MAX_NOTES) } : {}),
    ...(todos ? { todos } : {}),
    ...(autoFixCi ? { autoFixCi } : {}),
    kind,
    ...(fromProjectRow ? { fromProjectRow: true } : {}),
    ...(noProject ? { noProject: true } : {}),
    ...(typeof v.connector === "string" && v.connector.length > 0 ? { connector: v.connector } : {}),
    ...(routine ? { routine } : {}),
    vendor: coerceVendorId(typeof v.vendor === "string" ? v.vendor : undefined),
    ...(typeof v.command === "string" && v.command.trim().length > 0 ? { command: v.command } : {}),
    prStatus: coercePRStatus(v.prStatus),
    ...(typeof v.modelEffort === "string" && v.modelEffort.length > 0 ? { modelEffort: v.modelEffort } : {}),
    ...(typeof v.model === "string" && v.model.length > 0 ? { model: v.model } : {}),
    ...(typeof v.profile === "string" && v.profile.trim().length > 0 ? { profile: v.profile.trim() } : {}),
    ...(typeof v.groupId === "string" && v.groupId.length > 0 ? { groupId: v.groupId } : {}),
    ...(typeof v.groupTitle === "string" && v.groupTitle.length > 0 ? { groupTitle: v.groupTitle } : {}),
    ...(v.observedLanguage === "zh" || v.observedLanguage === "en" ? { observedLanguage: v.observedLanguage } : {}),
    ...(deletion ? { deletion } : {}),
    ...(quotaResume ? { quotaResume } : {}),
    ...(scheduledStart ? { scheduledStart } : {}),
    ...(linkedWorkItem ? { linkedWorkItem } : {}),
    ...(dispatcher ? { dispatcher } : {}),
    ...lineage,
    ...(v.deleteBranchPending === true ? { deleteBranchPending: true } : {}),
    ...(v.keepsCheckpoints === true ? { keepsCheckpoints: true } : {}),
    ...(typeof v.prompt === "string" && v.prompt.length > 0 ? { prompt: v.prompt } : {}),
    ...(typeof v.baseRef === "string" && v.baseRef.trim().length > 0 ? { baseRef: v.baseRef } : {}),
    ...(typeof v.worktreeName === "string" && v.worktreeName.trim().length > 0 ? { worktreeName: v.worktreeName } : {}),
    ...(v.worktreeRoot === "projects" ? { worktreeRoot: "projects" as const } : {}),
    ...(typeof v.gitRepo === "string" && v.gitRepo.trim().length > 0 ? { gitRepo: v.gitRepo } : {}),
    ...(extraRepos ? { extraRepos } : {}),
    ...(workspace ? { workspace } : {}),
    ...(sessionPrs ? { sessionPrs } : {}),
    ...(report ? { report } : {}),
    ...(progress ? { progress } : {}),
    ...(v.requireReport === true ? { requireReport: true } : {}),
    ...(typeof v.engineTitle === "string" && v.engineTitle ? { engineTitle: v.engineTitle } : {}),
    ...(v.worktreeOnly === true ? { worktreeOnly: true } : {}),
    ...(v.worktreeRemoved === true ? { worktreeRemoved: true } : {}),
    ...(v.archived === true ? { archived: true } : {}),
    createdAt: v.createdAt,
    updatedAt: v.updatedAt,
  }
}

function coerceWorkspace(value: unknown): TaskWorkspace | undefined {
  if (!value || typeof value !== "object") return undefined
  const w = value as Record<string, unknown>
  if (!isWorkspaceBackendId(w.backend)) return undefined
  return { backend: w.backend, ...(typeof w.ref === "string" && w.ref.length > 0 ? { ref: w.ref } : {}) }
}

function coerceExtraRepos(value: unknown, primary: string): TaskExtraRepo[] | undefined {
  if (!Array.isArray(value)) return undefined
  const out: TaskExtraRepo[] = []
  for (const entry of value) {
    if (out.length >= MULTI_REPO_CAP - 1) break
    if (!entry || typeof entry !== "object") continue
    const e = entry as Record<string, unknown>
    if (typeof e.name !== "string" || !REPO_NAME_RE.test(e.name)) continue
    if (typeof e.repo !== "string" || !pathSyntax(e.repo).isAbsolute(e.repo)) continue
    const repo = e.repo
    if (samePath(repo, primary) || out.some((o) => o.name === e.name || samePath(o.repo, repo))) continue
    out.push({
      name: e.name,
      repo,
      branch: typeof e.branch === "string" ? e.branch : "",
      worktreePath: typeof e.worktreePath === "string" ? e.worktreePath : "",
      ...(typeof e.baseRef === "string" && e.baseRef.trim().length > 0 ? { baseRef: e.baseRef } : {}),
      ...(coercePRStatus(e.prStatus) ? { prStatus: coercePRStatus(e.prStatus) } : {}),
    })
  }
  return out.length > 0 ? out : undefined
}

function coerceSessionPrs(value: unknown): TaskSessionPr[] | undefined {
  if (!Array.isArray(value)) return undefined
  const out: TaskSessionPr[] = []
  for (const entry of value) {
    if (!entry || typeof entry !== "object") continue
    const e = entry as Record<string, unknown>
    const url = typeof e.url === "string" ? canonicalPrUrl(e.url) : undefined
    if (!url || typeof e.addedAt !== "string" || out.some((o) => o.url === url)) continue
    const status = coercePRStatus(e.status)
    out.push({ url, addedAt: e.addedAt, ...(status ? { status } : {}) })
  }
  return out.length > 0 ? out.slice(-SESSION_PR_CAP) : undefined
}

function coerceWorkerReport(value: unknown): TaskWorkerReport | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined
  const v = value as Record<string, unknown>
  if (typeof v.at !== "string" || v.at.length === 0) return undefined
  return {
    at: v.at,
    ...(typeof v.branch === "string" && v.branch.length > 0 ? { branch: v.branch } : {}),
    ...(typeof v.pr === "number" && Number.isFinite(v.pr) ? { pr: v.pr } : {}),
    ...(typeof v.summary === "string" && v.summary.length > 0 ? { summary: v.summary } : {}),
  }
}

function coerceProgress(value: unknown): TaskProgress | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined
  const v = value as Record<string, unknown>
  if (typeof v.note !== "string" || v.note.length === 0 || typeof v.at !== "string" || v.at.length === 0)
    return undefined
  return { note: v.note, at: v.at }
}

function coerceDispatcher(value: unknown): TaskDispatcher | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined
  const v = value as Record<string, unknown>
  if (typeof v.taskId !== "string" || v.taskId.length === 0) return undefined
  if (typeof v.tabId !== "string" || v.tabId.length === 0) return undefined
  const group = coerceDispatcherGroup(v.group)
  return { taskId: v.taskId, tabId: v.tabId, ...(group && { group }) }
}

function coerceTaskRef(value: unknown, selfId: string): string | undefined {
  return typeof value === "string" && value.length > 0 && value !== selfId ? value : undefined
}

function coerceCwdSubpath(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length === 0) return undefined
  if (/^[/\\]|^[a-z]:/i.test(value)) return undefined
  return value.split(/[/\\]/).includes("..") ? undefined : value
}

function coerceLineage(v: Record<string, unknown>): Partial<Task> {
  const selfId = v.id as string
  const parentTaskId = coerceTaskRef(v.parentTaskId, selfId)
  const sharesWorkspaceOf = v.kind === "main" ? undefined : coerceTaskRef(v.sharesWorkspaceOf, selfId)
  const cwdSubpath = coerceCwdSubpath(v.cwdSubpath)
  const ptyAlias = coerceDispatcher(v.ptyAlias)
  return {
    ...(parentTaskId ? { parentTaskId: toTaskId(parentTaskId) } : {}),
    ...(sharesWorkspaceOf ? { sharesWorkspaceOf: toTaskId(sharesWorkspaceOf) } : {}),
    ...(cwdSubpath ? { cwdSubpath } : {}),
    ...(ptyAlias ? { ptyAlias } : {}),
  }
}

function coerceRoutine(value: unknown): TaskRoutineLink | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined
  const v = value as Record<string, unknown>
  if (typeof v.automationId !== "string" || v.automationId.length === 0) return undefined
  return { automationId: v.automationId }
}

function coerceQuotaResume(value: unknown): TaskQuotaResumeState | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined
  const v = value as Record<string, unknown>
  if (typeof v.resumeAt !== "string" || v.resumeAt.length === 0) return undefined
  if (typeof v.requestedAt !== "string" || v.requestedAt.length === 0) return undefined
  return {
    resumeAt: v.resumeAt,
    requestedAt: v.requestedAt,
    ...(typeof v.tabId === "string" && v.tabId ? { tabId: v.tabId } : {}),
    ...(typeof v.sendingAt === "string" && v.sendingAt ? { sendingAt: v.sendingAt } : {}),
  }
}

function coerceScheduledStart(value: unknown): TaskScheduledStart | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined
  const v = value as Record<string, unknown>
  if (typeof v.at !== "string" || v.at.length === 0) return undefined
  if (typeof v.prompt !== "string" || v.prompt.length === 0) return undefined
  return { at: v.at, prompt: v.prompt }
}

function coerceLinkedWorkItem(value: unknown): TaskLinkedWorkItem | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined
  const v = value as Record<string, unknown>
  if (v.provider !== "github") return undefined
  if (v.type !== "issue" && v.type !== "pr") return undefined
  if (typeof v.number !== "number" || !Number.isFinite(v.number)) return undefined
  if (typeof v.title !== "string" || typeof v.url !== "string" || v.url.length === 0) return undefined
  return { provider: v.provider, type: v.type, number: v.number, title: v.title, url: v.url }
}

function coerceDeletion(value: unknown): TaskDeletionState | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined
  const v = value as Record<string, unknown>
  if (
    (v.phase !== "queued" && v.phase !== "running" && v.phase !== "error") ||
    typeof v.force !== "boolean" ||
    typeof v.requestedAt !== "string" ||
    v.requestedAt.length === 0 ||
    (v.error !== undefined && typeof v.error !== "string")
  ) {
    return undefined
  }
  return {
    phase: v.phase,
    force: v.force,
    ...(typeof v.deleteBranch === "boolean" ? { deleteBranch: v.deleteBranch } : {}),
    requestedAt: v.requestedAt,
    ...(typeof v.error === "string" ? { error: v.error } : {}),
  }
}

function coercePRStatus(value: unknown): TaskPRStatus | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined
  const v = value as Record<string, unknown>
  if (!isPRProviderId(v.provider) || !isPRLifecycleState(v.lifecycle) || !isPRCheckState(v.checkState)) {
    return undefined
  }
  return {
    provider: v.provider,
    lifecycle: v.lifecycle,
    checkState: v.checkState,
    ...(typeof v.number === "number" && Number.isFinite(v.number) ? { number: v.number } : {}),
    ...(typeof v.url === "string" ? { url: v.url } : {}),
    ...(typeof v.title === "string" ? { title: v.title } : {}),
    ...(typeof v.additions === "number" && Number.isFinite(v.additions) ? { additions: v.additions } : {}),
    ...(typeof v.deletions === "number" && Number.isFinite(v.deletions) ? { deletions: v.deletions } : {}),
    ...(typeof v.baseRef === "string" ? { baseRef: v.baseRef } : {}),
    ...(typeof v.reviewDecision === "string" ? { reviewDecision: v.reviewDecision } : {}),
    ...(typeof v.mergeable === "string" ? { mergeable: v.mergeable } : {}),
    ...(typeof v.mergeState === "string" ? { mergeState: v.mergeState } : {}),
    ...(typeof v.headSha === "string" ? { headSha: v.headSha } : {}),
    ...(typeof v.lastCheckedAt === "string" ? { lastCheckedAt: v.lastCheckedAt } : {}),
    ...(typeof v.lastError === "string" ? { lastError: v.lastError } : {}),
  }
}

function isPRProviderId(v: unknown): v is TaskPRStatus["provider"] {
  return v === "github" || v === "gitlab" || v === "bitbucket" || v === "unknown"
}

function isPRLifecycleState(v: unknown): v is TaskPRStatus["lifecycle"] {
  return (
    v === "creating" || v === "open" || v === "ready_to_merge" || v === "merged" || v === "closed" || v === "unknown"
  )
}

function isPRCheckState(v: unknown): v is TaskPRStatus["checkState"] {
  return v === "none" || v === "pending" || v === "passing" || v === "failing" || v === "unknown"
}

function isTaskStatus(s: string): s is TaskStatus {
  return (
    s === "backlog" || s === "in_progress" || s === "in_review" || s === "done" || s === "canceled" || s === "error"
  )
}
