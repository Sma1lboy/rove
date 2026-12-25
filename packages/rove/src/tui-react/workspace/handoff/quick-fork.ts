import { repoBasename } from "@sma1lboy/rove-client/sidebar/groups.ts"
import { protocolSpec } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { engineDisplayName } from "@sma1lboy/rove-core/engine/session/interactive-command.ts"
import { t } from "@sma1lboy/rove-core/i18n/index.ts"
import { appendAttachmentRefs, stagePromptImage } from "@sma1lboy/rove-core/lib/node/attachments.ts"
import { userFacingErrorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { FORK_UNSUPPORTED_CODE } from "@sma1lboy/rove-core/orchestrator/errors.ts"
import type { SpawnChildInput } from "@sma1lboy/rove-core/orchestrator/spawn-child.ts"
import { deriveTitleFromPrompt } from "@sma1lboy/rove-core/orchestrator/title.ts"
import {
  type EnginePick,
  resolvePreferredVendor,
  setLastActiveVendor,
  setLastEnginePick,
} from "@sma1lboy/rove-core/state/prefs/vendor-prefs.ts"
import { addSavedRepo } from "@sma1lboy/rove-core/state/repos/repos.ts"
import type { TabsState } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { DEFAULT_TASK_VENDOR, type Task, type VendorId } from "@sma1lboy/rove-core/types/task.ts"
import { DEFAULT_BASE_REF, getCurrentBranch } from "@sma1lboy/rove-core/worktree/git-snapshot.ts"
import { useEffect, useState } from "react"
import { sentDraft } from "../../../state/drafts"
import type { QuickTaskComposerOptions, QuickTaskResult } from "../../component/quick-task-composer"
import { useLatest } from "../../lib/use-latest"
import { useSessionAction } from "../actions/use-session-action"
import { setTaskTabs } from "../tabs/terminal-tabs-shared"
import { type RoundOrchestrator, runQuickForkRound } from "./quick-fork-round"

export function quickForkComposerOptions(
  repo: string,
  engines: readonly VendorId[],
  defaultVendor: VendorId,
  branchFrom: string = repo,
): QuickTaskComposerOptions {
  return {
    draftKey: `quick-task/${repo}`,
    repoLabel: repoBasename(repo),
    engines,
    defaultVendor,
    defaultBaseRef: getCurrentBranch(branchFrom) ?? getCurrentBranch(repo) ?? DEFAULT_BASE_REF,
    engineLabel: engineDisplayName,
  }
}

export function quickForkDefaultVendor(detected: readonly VendorId[]): VendorId {
  const pref = resolvePreferredVendor()
  if (detected.length === 0 || detected.includes(pref)) return pref
  return detected[0] ?? pref
}

interface EngineFields {
  readonly modelEffort?: string
  readonly model?: string
  readonly title?: string
  readonly extraRepos?: readonly string[]
  readonly forkFrom?: string
}

export interface QuickForkSource {
  readonly taskId: string
  readonly branch: string | null
}

export interface QuickForkOrchestrator extends RoundOrchestrator {
  createTask(
    input: { repo: string; baseRef: string; vendor: VendorId } & Omit<EngineFields, "extraRepos" | "forkFrom"> & {
        forkFrom?: string
        extraRepos?: readonly { repo: string; baseRef?: string }[]
      },
  ): Promise<Task>
  setPrompt(id: string, prompt: string): Promise<void>
  spawnChildTask(input: SpawnChildInput): Promise<{ readonly task: Task }>
}

async function createQuickForkTask(
  orch: QuickForkOrchestrator,
  repo: string,
  baseRef: string,
  vendor: VendorId,
  fields: EngineFields = {},
  onForkRefused?: (reason: string) => void,
): Promise<Task> {
  setLastActiveVendor(vendor)
  addSavedRepo(repo)
  const input = {
    repo,
    baseRef,
    vendor,
    ...(fields.modelEffort ? { modelEffort: fields.modelEffort } : {}),
    ...(fields.model ? { model: fields.model } : {}),
    ...(fields.title ? { title: fields.title } : {}),
    ...(fields.extraRepos?.length ? { extraRepos: fields.extraRepos.map((repo) => ({ repo })) } : {}),
  }
  if (!fields.forkFrom) return orch.createTask(input)
  try {
    return await orch.createTask({ ...input, forkFrom: fields.forkFrom })
  } catch (err) {
    const message = userFacingErrorMessage(err)
    if (!message.includes(FORK_UNSUPPORTED_CODE)) throw err
    onForkRefused?.(message.replace(`${FORK_UNSUPPORTED_CODE}: `, ""))
    return orch.createTask(input)
  }
}

export async function runQuickFork(
  orch: QuickForkOrchestrator,
  repo: string,
  result: { baseRef: string; vendor: VendorId } & EngineFields,
  hooks: {
    signal?: AbortSignal
    selectTask: (id: string) => void
    enterTask: (id: string) => Promise<void>
    notifyError: (message: string) => void
    notify?: (message: string) => void
  },
): Promise<string | undefined> {
  try {
    const task = await createQuickForkTask(orch, repo, result.baseRef, result.vendor, result, (reason) =>
      hooks.notify?.(t("tasks.toast.forkLeftBehind", { reason })),
    )
    if (hooks.signal?.aborted) return undefined
    hooks.selectTask(task.id)
    await hooks.enterTask(task.id)
    return task.id
  } catch (err) {
    console.error("[rove workspace] quick-fork task.create failed:", err)
    hooks.notifyError(t("tasks.toast.forkFailed", { error: userFacingErrorMessage(err) }))
    return undefined
  }
}

export const runAgainDraftKey = (taskId: string): string => `run-again/${taskId}`

export function runAgainBase(task: Task) {
  return task.baseRef ?? getCurrentBranch(task.worktreePath || task.repo) ?? DEFAULT_BASE_REF
}

export async function runAgainTask(
  orch: QuickForkOrchestrator,
  task: Task,
  hooks: {
    signal?: AbortSignal
    selectTask: (id: string) => void
    enterTask: (id: string) => Promise<void>
    notifyError: (message: string) => void
  },
): Promise<string | undefined> {
  const prompt = task.prompt
  if (prompt === undefined) return undefined
  const baseRef = runAgainBase(task)
  const vendor = task.vendor ?? DEFAULT_TASK_VENDOR
  const taskId = await runQuickFork(
    orch,
    task.repo,
    { baseRef, vendor, model: task.model, modelEffort: task.modelEffort },
    hooks,
  )
  if (taskId === undefined) return undefined
  await orch.setPrompt(taskId, prompt).catch(() => undefined)
  return taskId
}

export async function runSpawnChild(
  orch: Pick<QuickForkOrchestrator, "spawnChildTask">,
  request: ChildSpawnRequest,
  hooks: {
    signal?: AbortSignal
    selectTask: (id: string) => void
    enterTask: (id: string) => Promise<void>
    notifyError: (message: string) => void
  },
): Promise<string | undefined> {
  try {
    const { task } = await orch.spawnChildTask({
      parentTaskId: request.parentTaskId,
      worktree: false,
      vendor: request.vendor,
      ...(request.title ? { title: request.title } : {}),
      ...request.pins,
    })
    if (hooks.signal?.aborted) return undefined
    if (request.tabs) setTaskTabs(task.id, request.tabs)
    hooks.selectTask(task.id)
    await hooks.enterTask(task.id)
    return task.id
  } catch (err) {
    if (!hooks.signal?.aborted) request.onSpawnFailure?.()
    console.error("[rove workspace] spawn child task failed:", err)
    hooks.notifyError(t("tasks.toast.childFailed", { error: userFacingErrorMessage(err) }))
    return undefined
  }
}

interface PendingInitialPrompt {
  readonly taskId: string
  readonly prompt: string
}

export interface ChildSpawnRequest {
  readonly onSpawnFailure?: () => void
  readonly parentTaskId: string
  readonly vendor: VendorId
  readonly prompt?: string
  readonly tabs?: TabsState
  readonly title?: string
  readonly pins?: EnginePick
}

export interface UseQuickForkResult {
  readonly onQuickFork: (repo: string, result: QuickTaskResult, source?: QuickForkSource) => void
  readonly onSpawnChild: (request: ChildSpawnRequest) => void
  readonly initialPromptFor: (taskId: string | undefined) => string | undefined
  readonly seedPrompt: (taskId: string, prompt: string) => void
  readonly runAgain: (task: Task) => void
}

export function useQuickFork(
  orch: QuickForkOrchestrator,
  hooks: {
    selectedId?: string | null
    selectTask: (id: string) => void
    enterTask: (id: string) => Promise<void>
    notifyError: (message: string) => void
    notify: (message: string) => void
    t: (key: string, vars?: Record<string, string | number>) => string
  },
): UseQuickForkResult {
  const begin = useSessionAction(hooks.selectedId ?? null)
  const [pending, setPending] = useState<PendingInitialPrompt | null>(null)

  const pendingRef = useLatest(pending)
  useEffect(() => {
    const value = pendingRef.current
    if (hooks.selectedId !== undefined && value !== null && value.taskId !== hooks.selectedId) setPending(null)
  }, [hooks.selectedId])

  async function onQuickFork(repo: string, result: QuickTaskResult, source?: QuickForkSource): Promise<void> {
    setLastEnginePick(result.vendor, result)
    const prompt = appendAttachmentRefs(
      result.prompt,
      protocolSpec(result.vendor).capabilities?.firstPromptImages
        ? result.attachments.map(stagePromptImage)
        : result.attachments,
    )
    if (result.attempts > 1) {
      const outcome = await runQuickForkRound(orch, repo, { ...result, prompt, attempts: result.attempts })
      if (outcome.created.length > 0) result.sent?.()
      if (outcome.failures.length > 0) {
        hooks.notifyError(
          `${hooks.t("quickTask.roundPartial", {
            ok: outcome.started.length,
            count: result.attempts,
            failed: outcome.failures.length,
          })}: ${outcome.failures.join("; ")}`,
        )
        return
      }
      hooks.notify(hooks.t("quickTask.startedRound", { count: outcome.started.length }))
      return
    }
    const taskId = await runQuickFork(
      orch,
      repo,
      {
        ...result,
        title: deriveTitleFromPrompt(prompt),
        ...(source && source.branch !== null && result.baseRef === source.branch ? { forkFrom: source.taskId } : {}),
      },
      {
        ...hooks,
        signal: begin(),
        selectTask: (id) => {
          setPending({ taskId: id, prompt })
          hooks.selectTask(id)
        },
      },
    )
    if (!taskId) return
    result.sent?.()
    await orch.setPrompt(taskId, prompt).catch(() => undefined)
  }

  async function onRunAgain(task: Task): Promise<void> {
    const sent = sentDraft(runAgainDraftKey(task.id))
    const started = await runAgainTask(orch, task, {
      ...hooks,
      signal: begin(),
      selectTask(taskId) {
        if (task.prompt !== undefined) setPending({ taskId, prompt: task.prompt })
        hooks.selectTask(taskId)
      },
    })
    if (started) sent()
  }

  function initialPromptFor(taskId: string | undefined): string | undefined {
    return taskId && pending?.taskId === taskId ? pending.prompt : undefined
  }

  async function onSpawnChild(request: ChildSpawnRequest): Promise<void> {
    await runSpawnChild(orch, request, {
      ...hooks,
      signal: begin(),
      selectTask: (taskId) => {
        if (request.prompt !== undefined) setPending({ taskId, prompt: request.prompt })
        hooks.selectTask(taskId)
      },
    })
  }

  return {
    onQuickFork: (repo, result, source) => void onQuickFork(repo, result, source),
    onSpawnChild: (request) => void onSpawnChild(request),
    initialPromptFor,
    seedPrompt: (taskId, prompt) => setPending({ taskId, prompt }),
    runAgain: (task) => void onRunAgain(task),
  }
}
