import { availableEngineIds } from "@sma1lboy/rove-core/engine/account-detect.ts"
import { t } from "@sma1lboy/rove-core/i18n/index.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/error-message.ts"
import { addSavedRepo, getSavedRepos, resolveMainRepoRoot } from "@sma1lboy/rove-core/state/repos.ts"
import { DEFAULT_TASK_VENDOR, type VendorId } from "@sma1lboy/rove-core/types/task.ts"
import type { NewTaskDialogOptions, NewTaskInput } from "../component/new-task-dialog/state"
import type { TaskActionContext } from "./task-actions"

export interface FirstPromptStart {
  readonly prompt: string
  readonly vendor: VendorId
  readonly baseRef: string
  readonly modelEffort?: string
  readonly profile?: string
  readonly model?: string
  readonly tier?: string
  readonly extraRepos?: readonly string[]
}

export interface CreateTaskContext extends TaskActionContext {
  readonly promptNewTask: (
    defaultRepo: string,
    repos: readonly string[],
    opts: NewTaskDialogOptions,
  ) => Promise<NewTaskInput | undefined>
  readonly lastVendor: () => VendorId | undefined
  readonly rememberVendor: (vendor: VendorId) => void
  readonly onRepoSaved?: () => void
  readonly selectTask?: (id: string) => void
  readonly enterTask?: (id: string) => void | Promise<void>
  readonly startWithPrompt?: (repo: string, start: FirstPromptStart) => void
  readonly openEngine?: (taskId: string) => Promise<void>
  readonly openScratch?: (
    vendor: VendorId,
    prompt?: string,
    pick?: { model?: string; modelEffort?: string; profile?: string; dir?: string },
  ) => void
}

const CREATE_TOAST = "task-create"

function projectSet(repos: readonly string[]): ReadonlySet<string> {
  return new Set(repos.map((repo) => repo.trim().replace(/[\\/]+$/, "")).filter(Boolean))
}

function mainRoot(repo: string): string {
  try {
    return resolveMainRepoRoot(repo)
  } catch {
    return repo
  }
}

export interface CreateTaskSeed {
  readonly repo: string
  readonly baseRef?: string
}

export async function createTaskFlow(ctx: CreateTaskContext, seed?: CreateTaskSeed): Promise<void> {
  const repos = getSavedRepos()
  const defaultRepo = seed?.repo ?? ""
  const defaultVendor = ctx.lastVendor() ?? DEFAULT_TASK_VENDOR
  const availableVendors = await availableEngineIds()
  if (availableVendors.length === 0) {
    ctx.notifyInfo?.("No engine CLI detected — install a supported engine, or add one in Settings → Engines")
  }
  const orch = ctx.orch
  const result = await ctx.promptNewTask(defaultRepo, repos, {
    defaultVendor,
    availableVendors,
    discoverAdoptable: orch ? (repo) => orch.discoverAdoptableWorktrees(repo) : undefined,
    mainRepos: projectSet(repos),
    ...(seed?.baseRef ? { initialBaseRef: seed.baseRef } : {}),
  })
  if (!result) return
  if (result.mode === "scratch") {
    ctx.rememberVendor(result.vendor)
    const { model, modelEffort, profile, dir } = result
    if (dir) ctx.notifyInfo?.(t("newTask.plainFolder"))
    ctx.openScratch?.(result.vendor, result.prompt, {
      ...(model ? { model } : {}),
      ...(modelEffort ? { modelEffort } : {}),
      ...(profile ? { profile } : {}),
      ...(dir ? { dir } : {}),
    })
    return
  }
  const repo = addSavedRepo(result.repo).path
  const extraRepos = result.mode === "adopt" || result.mode === "open" ? [] : (result.extraRepos ?? []).map(mainRoot)
  ctx.rememberVendor(result.vendor)
  ctx.onRepoSaved?.()
  if (!orch) {
    ctx.logger.error(`${ctx.logPrefix} no daemon; cannot create task`)
    ctx.notifyError?.(t("tasks.toast.noDaemonWorktree"))
    return
  }
  if (result.mode === "open") {
    try {
      const session = await orch.openDirectoryTask({ dir: await orch.ensureProject(repo), vendor: result.vendor })
      await ctx.reload?.()
      ctx.selectTask?.(session.id)
      await ctx.enterTask?.(session.id)
    } catch (err) {
      ctx.logger.error(`${ctx.logPrefix} open project failed:`, err)
      ctx.notifyError?.(t("newTask.open.failed", { error: errorMessage(err) }))
    }
    return
  }
  if (result.mode !== "adopt" && result.prompt && ctx.startWithPrompt) {
    ctx.startWithPrompt(repo, {
      prompt: result.prompt,
      vendor: result.vendor,
      baseRef: result.baseRef,
      ...(result.modelEffort ? { modelEffort: result.modelEffort } : {}),
      ...(result.profile ? { profile: result.profile } : {}),
      ...(result.model ? { model: result.model } : {}),
      ...(result.tier ? { tier: result.tier } : {}),
      ...(extraRepos.length > 0 ? { extraRepos } : {}),
    })
    return
  }
  ctx.notifyInfo?.("Creating task…", { key: CREATE_TOAST })
  let createdId: string | undefined
  let engineFailed = false
  if (result.mode === "adopt") {
    const total = result.adopt.length
    let adopted = 0
    let firstError: string | undefined
    for (const w of result.adopt) {
      try {
        const task = await orch.adoptWorktree({
          repo,
          worktreePath: w.worktreePath,
          branch: w.branch,
          vendor: result.vendor,
        })
        createdId = task.id
        adopted++
      } catch (err) {
        if (firstError === undefined) firstError = errorMessage(err)
        ctx.logger.error(`${ctx.logPrefix} adoptWorktree failed for ${w.worktreePath}:`, err)
      }
    }
    if (adopted === 0) {
      ctx.notifyError?.(t("newTask.adopt.summaryNone", { error: firstError ?? "" }))
      return
    }
    if (adopted < total) ctx.notifyInfo?.(t("newTask.adopt.summaryPartial", { done: adopted, total }))
    else ctx.notifyInfo?.(t("newTask.adopt.summaryAll", { count: adopted }))
  } else {
    try {
      const task = await orch.createTask({
        repo,
        baseRef: result.baseRef,
        vendor: result.vendor,
        ...(result.modelEffort ? { modelEffort: result.modelEffort } : {}),
        ...(result.profile ? { profile: result.profile } : {}),
        ...(result.model ? { model: result.model } : {}),
        ...(result.tier ? { tier: result.tier } : {}),
        ...(extraRepos.length > 0 ? { extraRepos: extraRepos.map((repo) => ({ repo })) } : {}),
      })
      createdId = task.id
    } catch (err) {
      ctx.logger.error(`${ctx.logPrefix} task.create failed:`, err)
      ctx.notifyError?.(t("tasks.toast.createFailed", { error: errorMessage(err) }), { key: CREATE_TOAST })
      return
    }
    await ctx.openEngine?.(createdId).catch((err: unknown) => {
      engineFailed = true
      ctx.logger.error(`${ctx.logPrefix} engine start failed:`, err)
      ctx.notifyError?.(t("tasks.toast.engineStartFailed"), {
        key: CREATE_TOAST,
        hint: t("tasks.toast.engineStartRetry", { error: errorMessage(err) }),
      })
    })
  }
  await ctx.reload?.()
  if (createdId) {
    ctx.selectTask?.(createdId)
    if (!engineFailed) await ctx.enterTask?.(createdId)
  }
}
