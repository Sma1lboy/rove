import type { ApiEnvelope, ApiParams } from "@sma1lboy/rove-mod-sdk/contract"
import type { DaemonRpcClient } from "../../client/rpc.ts"
import type { DaemonOrchestrator, DaemonTask } from "../contracts/contracts.ts"
import { logDaemonError, logDaemonInfo } from "../infra/crash-log.ts"
import type { DaemonRuntimeAdapter } from "../runtime/runtime.ts"
import { startTicker } from "../runtime/ticker.ts"
import type { PendingStart, PendingStartsStore } from "../stores/pending-starts-store.ts"

export const DEFAULT_SCHEDULED_START_TICK_MS = 15_000

export interface ScheduledStartDeps {
  readonly orch: Pick<
    DaemonOrchestrator,
    "listTasks" | "getTask" | "setScheduledStart" | "setPrompt" | "ensureProject" | "openDirectoryTask"
  >
  readonly runtime: Pick<
    DaemonRuntimeAdapter,
    "startTaskSessionWithPrompt" | "openSandbox" | "ownSandbox" | "closeSandbox" | "cloneRepo"
  >
  readonly link: DaemonRpcClient | (() => DaemonRpcClient)
  readonly pending?: PendingStartsStore
  readonly invoke?: (verb: string, params: ApiParams) => Promise<ApiEnvelope>
}

export function dueScheduledStarts(tasks: readonly DaemonTask[], nowMs: number): DaemonTask[] {
  return tasks.filter((task) => {
    if (!task.scheduledStart || task.deletion) return false
    const at = Date.parse(task.scheduledStart.at)
    return !Number.isFinite(at) || at <= nowMs
  })
}

export type ScheduledStartOutcome = "started" | "failed" | "dropped"

export async function startScheduledNow(deps: ScheduledStartDeps, taskId: string): Promise<ScheduledStartOutcome> {
  const task = deps.orch.getTask(taskId)
  const schedule = task?.scheduledStart
  if (!task || !schedule) return "dropped"
  await deps.orch.setScheduledStart(taskId, null)
  if (task.deletion || task.prompt) {
    logDaemonInfo("scheduled-start", `dropped task=${taskId} (${task.deletion ? "being deleted" : "already started"})`)
    return "dropped"
  }
  await deps.orch.setPrompt(taskId, schedule.prompt)
  const link = typeof deps.link === "function" ? deps.link() : deps.link
  const outcome = await deps.runtime.startTaskSessionWithPrompt(link, taskId, schedule.prompt)
  logDaemonInfo("scheduled-start", `start task=${taskId} started=${outcome.started} ${outcome.error ?? ""}`.trim())
  return outcome.started ? "started" : "failed"
}

export async function firePendingStart(deps: ScheduledStartDeps, start: PendingStart): Promise<ScheduledStartOutcome> {
  const pending = deps.pending
  if (!pending?.get(start.id) || pending.running.has(start.id)) return "dropped"
  pending.running.add(start.id)
  try {
    if (start.sandbox) await closeSandbox(deps, start.sandbox)
    const made = await cloneFirst(deps, start)
      .then((cloned) => cloned ?? createPendingStart(deps, start))
      .catch((err: unknown) => ({ error: err instanceof Error ? err.message : String(err) }))
    const error = "error" in made ? made.error : undefined
    logDaemonInfo("scheduled-start", `pending start=${start.id} ${error ? `failed: ${error}` : "started"}`)
    if (pending.canceled.delete(start.id)) {
      if ("taskId" in made && made.taskId)
        await deps.invoke?.("delete", { "task-id": made.taskId, force: true, wait: true })
      if ("sandbox" in made && made.sandbox) await closeSandbox(deps, made.sandbox)
      return "dropped"
    }
    if (!error) {
      if ("taskId" in made && made.taskId) pending.started.set(start.id, made.taskId)
      await pending.remove(start.id)
      return "started"
    }
    await pending.fail(start, error)
    return "failed"
  } finally {
    pending.running.delete(start.id)
    pending.progress.delete(start.id)
    pending.aborts.delete(start.id)
  }
}

async function cloneFirst(deps: ScheduledStartDeps, start: PendingStart): Promise<{ error: string } | undefined> {
  if (!start.clones?.length) return undefined
  const clone = deps.runtime.cloneRepo
  if (!clone) return { error: "this daemon cannot clone" }
  const abort = new AbortController()
  deps.pending?.aborts.set(start.id, abort)
  for (const { url, dir } of start.clones) {
    const note = (line: string) => deps.pending?.progress.set(start.id, line)
    note(`cloning ${url}`)
    const done = await clone(url, dir, note, abort.signal)
    if (abort.signal.aborted) return { error: "removed" }
    if (done.error) return { error: `CLONE_FAILED: ${done.output ?? done.error}` }
  }
  return undefined
}

async function closeSandbox(deps: ScheduledStartDeps, alias: string): Promise<void> {
  await deps.runtime.closeSandbox?.(alias).catch((err) => logDaemonError("scheduled-start", err))
}

type Made = { readonly taskId?: string; readonly sandbox?: string } | { readonly error: string }

async function createPendingStart(deps: ScheduledStartDeps, start: PendingStart): Promise<Made> {
  const { create } = start
  if (create.via === "add") {
    if (!deps.invoke) return { error: "this daemon cannot run verbs" }
    const { sandbox, "sandbox-size": sandboxSize, ...params } = create.params
    const provider = typeof sandbox === "string" ? sandbox : "e2b"
    const size = typeof sandboxSize === "string" ? sandboxSize : undefined
    const box = sandbox ? await openSandbox(deps, start, provider, size) : undefined
    if (box && "error" in box) return box
    const where: ApiParams = box ? { "workspace-on": box.alias, clone: true } : {}
    const on = box?.alias ?? params["workspace-on"]
    if (params.clone || box) deps.pending?.progress.set(start.id, `cloning ${start.repo} on ${on}`)
    const envelope = await deps.invoke("add", { ...params, ...where, prompt: start.prompt })
    if (!envelope.ok) {
      if (box) await closeSandbox(deps, box.alias)
      if (box) await deps.pending?.keepSandbox(start.id, undefined)
      return { error: `${envelope.error.code}: ${envelope.error.message}` }
    }
    if (box) await deps.runtime.ownSandbox?.(box.alias, envelope.result)
    const added = envelope.result as { taskId?: unknown; tasks?: ReadonlyArray<{ taskId?: unknown }> } | undefined
    const taskId = added?.taskId ?? added?.tasks?.[0]?.taskId
    return { ...(typeof taskId === "string" ? { taskId } : {}), ...(box ? { sandbox: box.alias } : {}) }
  }
  const dir = create.project ? await deps.orch.ensureProject(create.dir) : create.dir
  const task = await deps.orch.openDirectoryTask({
    dir,
    ...(create.vendor ? { vendor: create.vendor as DaemonTask["vendor"] } : {}),
    ...(create.model ? { model: create.model } : {}),
    ...(create.effort ? { modelEffort: create.effort } : {}),
    ...(start.title ? { title: start.title } : {}),
  })
  await deps.orch.setPrompt(task.id, start.prompt)
  const link = typeof deps.link === "function" ? deps.link() : deps.link
  const outcome = await deps.runtime.startTaskSessionWithPrompt(link, task.id, start.prompt)
  return outcome.started ? { taskId: task.id } : { error: outcome.error ?? "engine session did not start" }
}

async function openSandbox(
  deps: ScheduledStartDeps,
  start: PendingStart,
  provider: string,
  size: string | undefined,
): Promise<{ readonly alias: string } | { readonly error: string }> {
  const open = deps.runtime.openSandbox
  if (!open) return { error: "this daemon cannot open sandboxes" }
  const note = (line: string) => deps.pending?.progress.set(start.id, line)
  note(`starting ${provider === "daytona" ? "a Daytona" : "an E2B"} sandbox`)
  const alias = await open(provider, note, size)
  if (deps.pending?.canceled.has(start.id)) {
    await closeSandbox(deps, alias)
    return { error: "removed" }
  }
  await deps.pending?.keepSandbox(start.id, alias)
  return { alias }
}

export function startScheduledStartRunner(
  deps: ScheduledStartDeps,
  tickMs: number = DEFAULT_SCHEDULED_START_TICK_MS,
  now: () => number = Date.now,
): ReturnType<typeof startTicker> {
  const fireDue = () =>
    Promise.all(
      (deps.pending?.due(now()) ?? []).map((start) =>
        firePendingStart(deps, start).catch((err) => logDaemonError("scheduled-start", err)),
      ),
    )
  if (deps.pending) deps.pending.onAdd = () => void fireDue()
  return startTicker({
    name: "scheduled-start",
    tickMs,
    immediate: true,
    run: async () => {
      for (const task of dueScheduledStarts(deps.orch.listTasks(), now())) {
        await startScheduledNow(deps, task.id).catch((err) => logDaemonError("scheduled-start", err))
      }
      await fireDue()
    },
  })
}
