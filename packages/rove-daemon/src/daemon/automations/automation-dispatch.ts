import { runsBot } from "../contracts/bot-rows.ts"
import type { Automation, AutomationRunStatus, DaemonOrchestrator, DaemonTask } from "../contracts/contracts.ts"
import type { RunnabilityVerdict, SkipReason, SkipVerdict } from "../contracts/runnability-contracts.ts"
import { ptyScopeFor } from "../pty/pty-alias.ts"
import type { DaemonRuntimeAdapter } from "../runtime/runtime.ts"
import { type GateLedger, carryOwedGateAnswers } from "../stores/gate-handoff.ts"
import { type AutomationEnvPolicy, automationSessionEnvPolicy } from "./automation-env.ts"
import { assertAutomationTargetTask, automationTarget } from "./automation-target.ts"
import { ensureRoutineCwd, routineDir } from "./routine-dir.ts"

export type DispatchOrchestrator = Pick<DaemonOrchestrator, "createTask" | "openDirectoryTask" | "getTask"> &
  Partial<Pick<DaemonOrchestrator, "listTasks" | "setCommand" | "setVendor" | "setQuotaResume">>

export type DispatchRuntime = Pick<
  DaemonRuntimeAdapter,
  "startTaskSessionWithPrompt" | "deliverPromptToLiveEngineDetailed" | "deliverPromptToLiveEngineTabDetailed"
> &
  Partial<Pick<DaemonRuntimeAdapter, "stopTaskEngineTab" | "defaultTaskVendor" | "wakeBot">>

export interface DispatchRunnability {
  check(taskId: string, tabId: string | null, ignore?: readonly SkipReason[]): RunnabilityVerdict
  freshQuota(vendor: string | undefined): SkipVerdict | undefined
}

export interface DispatchDeps {
  readonly orch: DispatchOrchestrator
  readonly runtime: DispatchRuntime
  readonly link: () => import("../../client/rpc.ts").DaemonRpcClient
  readonly now?: () => number
  readonly canDeliver?: () => boolean
  readonly gates?: GateLedger
  readonly runnability?: DispatchRunnability
  readonly createTask?: () => Promise<DaemonTask>
}

export interface DispatchOutcome {
  readonly status: AutomationRunStatus
  readonly taskId?: string
  readonly tabId?: string
  readonly error?: string
  readonly sessionTaskIdToClear?: boolean
  readonly sessionTaskIdToSet?: string
  readonly resumed?: boolean
  readonly blocked?: SkipVerdict
}

export function resolveStandingTask(
  orch: DispatchOrchestrator,
  automation: Automation,
): { task: DaemonTask } | { task: null; hadStaleLink: boolean } {
  const id = automation.sessionTaskId
  if (!id) return { task: null, hadStaleLink: false }
  const task = orch.getTask(id)
  if (!task || task.deletion || !task.worktreePath) return { task: null, hadStaleLink: true }
  return { task }
}

export async function syncStandingEngine(
  orch: DispatchOrchestrator,
  automation: Automation,
  task: DaemonTask,
  defaultVendor?: string,
) {
  const vendor = automation.vendor ?? defaultVendor
  if (!vendor || !orch.setCommand || !orch.setVendor) throw new Error("standing engine configuration unavailable")
  if (
    task.command !== vendor ||
    task.vendor !== vendor ||
    task.model !== automation.model ||
    task.modelEffort !== automation.modelEffort
  ) {
    await orch.setCommand(task.id, vendor, vendor)
    await orch.setVendor(task.id, vendor, automation.modelEffort ?? "", automation.model ?? "")
  }
  if (task.quotaResume) await orch.setQuotaResume?.(task.id, null)
}

const ALARMING_REFUSALS: Partial<Record<SkipReason, true>> = { "engine-dead": true, "engine-error": true }

function blockedOutcome(
  verdict: RunnabilityVerdict | SkipVerdict | undefined,
  where: { taskId?: string; tabId?: string },
): DispatchOutcome | undefined {
  if (!verdict || verdict.run) return undefined
  const error = `${verdict.reason}${verdict.detail ? `: ${verdict.detail}` : ""}${verdict.until ? ` (until ${verdict.until})` : ""}`
  const status = ALARMING_REFUSALS[verdict.reason] ? "dispatch_failed" : "skipped_blocked"
  return { status, ...where, blocked: verdict, error }
}

const atMenuOutcome = (where: { taskId: string; tabId?: string }, error?: string): DispatchOutcome => ({
  ...(blockedOutcome({ run: false, reason: "awaiting-permission" }, where) as DispatchOutcome),
  ...(error ? { status: "dispatch_failed", error } : {}),
})

async function createRunTask(deps: DispatchDeps, automation: Automation): Promise<DaemonTask> {
  if (deps.createTask) return await deps.createTask()
  const routine = { routine: { automationId: automation.id } }
  if (!automation.repo) {
    return await deps.orch.openDirectoryTask({
      dir: automation.workDir ?? routineDir(automation.id),
      title: automation.name,
      noProject: true,
      ...(automation.vendor ? { vendor: automation.vendor } : {}),
      ...(automation.model ? { model: automation.model } : {}),
      ...(automation.modelEffort ? { modelEffort: automation.modelEffort } : {}),
      ...routine,
    })
  }
  return await deps.orch.createTask({
    repo: automation.repo,
    title: automation.name,
    ...(automation.vendor ? { vendor: automation.vendor } : {}),
    ...(automation.model ? { model: automation.model } : {}),
    ...(automation.modelEffort ? { modelEffort: automation.modelEffort } : {}),
    ...(automation.baseRef ? { baseRef: automation.baseRef } : {}),
    ...routine,
  })
}

async function spawnWithPrompt(
  deps: DispatchDeps,
  prompt: string,
  taskId: string,
  status: AutomationRunStatus,
  options: {
    readonly newConversation?: boolean
    readonly resumedPrompt?: string
    readonly envPolicy?: AutomationEnvPolicy
  } = {},
): Promise<DispatchOutcome> {
  if (deps.canDeliver?.() === false) return { status: "skipped_cancelled", taskId }
  const owed = carryOwedGateAnswers(deps.gates, taskId, null, prompt)
  const resumedPrompt =
    options.resumedPrompt === undefined
      ? undefined
      : carryOwedGateAnswers(deps.gates, taskId, null, options.resumedPrompt).prompt
  const outcome = await deps.runtime
    .startTaskSessionWithPrompt(deps.link(), taskId, owed.prompt, {
      ...(options.newConversation ? { newConversation: true } : {}),
      ...(resumedPrompt === undefined ? {} : { resumedPrompt }),
      ...(options.envPolicy ? { envPolicy: options.envPolicy } : {}),
    })
    .catch((error: unknown) => ({ started: false, error: String(error), resumed: false, atMenu: undefined }))
  if (outcome.atMenu) return atMenuOutcome({ taskId }, outcome.error)
  if (!outcome.started) {
    return { status: "dispatch_failed", taskId, error: outcome.error ?? "engine session did not start" }
  }
  await owed.commit()
  return { status, taskId, ...(outcome.resumed ? { resumed: true } : {}) }
}

export interface DispatchTarget {
  readonly taskId: string
  readonly tabId: string | null
  readonly fresh: boolean
}

export type DispatchPrompt = string | ((target: DispatchTarget) => Promise<string>)

async function resolvePrompt(prompt: DispatchPrompt, target: DispatchTarget) {
  return typeof prompt === "string" ? prompt : await prompt(target)
}

async function dispatchExistingTab(
  deps: DispatchDeps,
  automation: Automation,
  target: { readonly taskId: string; readonly tabId: string },
  prompt: DispatchPrompt,
): Promise<DispatchOutcome> {
  try {
    await assertAutomationTargetTask(automation, deps.orch)
  } catch (error) {
    return { status: "skipped_unavailable", taskId: target.taskId, tabId: target.tabId, error: String(error) }
  }
  const task = deps.orch.getTask(target.taskId)
  if (!task || task.deletion || !task.worktreePath) {
    return {
      status: "skipped_unavailable",
      taskId: target.taskId,
      tabId: target.tabId,
      error: "target task unavailable",
    }
  }
  if (deps.canDeliver?.() === false) return { status: "skipped_cancelled", taskId: task.id, tabId: target.tabId }
  let started: [SkipReason[]] | [] = []
  if (runsBot(task.connector) && deps.runtime.wakeBot) {
    try {
      if (await deps.runtime.wakeBot(task.id, target.tabId)) started = [["engine-dead"]]
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error)
      return { status: "dispatch_failed", taskId: task.id, tabId: target.tabId, error: `the bot did not start: ${why}` }
    }
    if (deps.canDeliver?.() === false) return { status: "skipped_cancelled", taskId: task.id, tabId: target.tabId }
  }
  const currentTask = deps.orch.getTask(task.id)
  if (!currentTask || currentTask.deletion || !currentTask.worktreePath) {
    return { status: "skipped_unavailable", taskId: task.id, tabId: target.tabId, error: "target task unavailable" }
  }
  const blocked = blockedOutcome(deps.runnability?.check(task.id, target.tabId, ...started), {
    taskId: task.id,
    tabId: target.tabId,
  })
  if (blocked) return blocked
  const text = await resolvePrompt(prompt, { taskId: task.id, tabId: target.tabId, fresh: false })
  const owed = carryOwedGateAnswers(deps.gates, task.id, target.tabId, text)
  const result = await deps.runtime.deliverPromptToLiveEngineTabDetailed(
    {
      id: task.id,
      tabId: target.tabId,
      vendor: task.vendor,
      command: task.command,
      worktreePath: task.worktreePath,
      scope: ptyScopeFor(deps.orch.listTasks?.() ?? [], task.id),
    },
    owed.prompt,
  )
  if (result.outcome === "delivered") await owed.commit()
  return await liveDeliveryOutcome(deps, automation, task.id, result)
}

async function dispatchFreshTask(
  deps: DispatchDeps,
  automation: Automation,
  prompt: DispatchPrompt,
  envPolicy: AutomationEnvPolicy | undefined,
): Promise<DispatchOutcome> {
  const quota = blockedOutcome(deps.runnability?.freshQuota(automation.vendor), {})
  if (quota) return quota
  const task = await createRunTask(deps, automation)
  return await spawnWithPrompt(
    deps,
    await resolvePrompt(prompt, { taskId: task.id, tabId: "tab-1", fresh: true }),
    task.id,
    "dispatched",
    envPolicy ? { envPolicy } : {},
  )
}

async function dispatchStandingTask(
  deps: DispatchDeps,
  automation: Automation,
  prompt: DispatchPrompt,
  envPolicy: AutomationEnvPolicy | undefined,
): Promise<DispatchOutcome> {
  const standing = resolveStandingTask(deps.orch, automation)
  if (standing.task === null) {
    const quota = blockedOutcome(deps.runnability?.freshQuota(automation.vendor), {})
    if (quota) return quota
    const task = await createRunTask(deps, automation)
    const outcome = await spawnWithPrompt(
      deps,
      await resolvePrompt(prompt, { taskId: task.id, tabId: "tab-1", fresh: true }),
      task.id,
      "dispatched",
      envPolicy ? { envPolicy } : {},
    )
    return {
      ...outcome,
      sessionTaskIdToSet: task.id,
      ...(standing.hadStaleLink ? { sessionTaskIdToClear: true } : {}),
    }
  }

  const task = standing.task
  const restart =
    automation.restartEngine ||
    (automation.vendor &&
      (automation.vendor !== task.vendor ||
        (task.command && task.command !== automation.vendor) ||
        automation.model !== task.model ||
        automation.modelEffort !== task.modelEffort))
  const blocked = blockedOutcome(
    deps.runnability?.check(task.id, null, restart ? ["engine-dead", "engine-error", "quota"] : ["engine-dead"]),
    { taskId: task.id },
  )
  if (blocked) return blocked
  const scope = ptyScopeFor(deps.orch.listTasks?.() ?? [], task.id)
  const rebuild = async (): Promise<DispatchOutcome> => {
    if (deps.canDeliver?.() === false) return { status: "skipped_cancelled", taskId: task.id }
    if (restart) await syncStandingEngine(deps.orch, automation, task, deps.runtime.defaultTaskVendor)
    if (!deps.runtime.stopTaskEngineTab) throw new Error("engine restart unavailable")
    await deps.runtime.stopTaskEngineTab(task.id, "tab-1", scope)
    const full = await resolvePrompt(prompt, { taskId: task.id, tabId: null, fresh: true })
    const outcome = await spawnWithPrompt(deps, full, task.id, "revived", { newConversation: true, envPolicy })
    return outcome.status === "revived" ? { ...outcome, sessionTaskIdToSet: task.id } : outcome
  }
  if (restart) return await rebuild()
  const text = await resolvePrompt(prompt, { taskId: task.id, tabId: null, fresh: false })
  const owed = carryOwedGateAnswers(deps.gates, task.id, null, text)
  const result = await deps.runtime.deliverPromptToLiveEngineDetailed(
    {
      id: task.id,
      vendor: task.vendor,
      command: task.command,
      worktreePath: task.worktreePath,
      scope,
      standing: true,
    },
    owed.prompt,
  )
  if (result.outcome === "wrong-engine") return await rebuild()
  if (result.outcome === "awaiting-permission") return atMenuOutcome({ taskId: task.id }, result.error)
  if (result.outcome === "delivered") {
    await owed.commit()
    return await liveDeliveryOutcome(deps, automation, task.id, result)
  }
  const fullText = await resolvePrompt(prompt, { taskId: task.id, tabId: null, fresh: true })
  return await spawnWithPrompt(deps, fullText, task.id, "revived", {
    ...(automation.newConversation ? { newConversation: true } : { resumedPrompt: text }),
    ...(envPolicy ? { envPolicy } : {}),
  })
}

export async function dispatchAutomation(
  deps: DispatchDeps,
  automation: Automation,
  prompt: DispatchPrompt = automation.prompt,
): Promise<DispatchOutcome> {
  if (deps.canDeliver?.() === false) return { status: "skipped_cancelled" }
  const target = automationTarget(automation)
  if (target.kind === "existing-tab") return await dispatchExistingTab(deps, automation, target, prompt)
  if (!automation.repo) await ensureRoutineCwd(automation)
  const envPolicy = automationSessionEnvPolicy(automation)
  if (target.kind === "fresh") return await dispatchFreshTask(deps, automation, prompt, envPolicy)
  return await dispatchStandingTask(deps, automation, prompt, envPolicy)
}

async function liveDeliveryOutcome(
  deps: DispatchDeps,
  automation: Automation,
  taskId: string,
  result: Awaited<ReturnType<DispatchRuntime["deliverPromptToLiveEngineTabDetailed"]>>,
): Promise<DispatchOutcome> {
  switch (result.outcome) {
    case "awaiting-permission":
      return atMenuOutcome({ taskId, tabId: automation.target?.tabId }, result.error)
    case "delivered":
      return { status: "dispatched", taskId, tabId: result.tabId }
    default:
      return {
        status: "dispatch_failed",
        taskId,
        tabId: automation.target?.tabId,
        error:
          result.outcome === "no-engine"
            ? "no running engine was seen in the target tab; look at it, and restart it only if it ended"
            : "target tab has no live session",
      }
  }
}
