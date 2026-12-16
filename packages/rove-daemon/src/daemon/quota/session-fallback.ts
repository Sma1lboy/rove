import type { DaemonHandlerContext } from "../handlers/handlers.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import { type EngineChoice, engineQueue } from "./engine-fallback.ts"
import { messageResetAt } from "./quota-message.ts"
import { exhaustedResetAtMs } from "./quota-resume.ts"

type Reason = "quota" | "startup"

export class SessionFallback {
  private readonly attempts = new Map<string, Promise<boolean>>()
  private readonly holds = new Map<string, number>()

  previous(ctx: DaemonHandlerContext, taskId: string, tabId: string) {
    const child = ctx.tabs?.get(taskId).state?.tabs.find((t) => t.id === tabId)?.fallbackChildId
    return typeof child === "string" && ctx.orch.getTask(child)
      ? Promise.resolve(true)
      : this.attempts.get(`${taskId}::${tabId}`)
  }

  turnStarted(ctx: DaemonHandlerContext, taskId: string, tabId: string) {
    if (ctx.tabs?.get(taskId).state?.tabs.some((t) => t.id === tabId && t.fallbackChildId)) {
      ctx.tabs.apply(taskId, [{ op: "patch", id: tabId, unset: ["fallbackChildId"] }])
    }
  }

  continue(ctx: DaemonHandlerContext, taskId: string, tabId: string, reason: Reason, note?: string) {
    if (reason === "quota" && /\b(?:529|overloaded)\b/i.test(note ?? "")) return
    const key = `${taskId}::${tabId}`
    const pending = this.previous(ctx, taskId, tabId)
    if (pending) return pending
    const task = ctx.orch.getTask(taskId)
    if (
      !task?.worktreePath ||
      task.deletion ||
      task.archived ||
      task.routine ||
      task.connector ||
      task.worktreeOnly ||
      task.status === "done" ||
      task.status === "canceled"
    )
      return
    const configured = ctx.runtime.getPersistedString("engineFallback")
    if (!configured || !ctx.runtime.invokeApi) return
    let queue: EngineChoice[]
    try {
      queue = engineQueue(configured)
    } catch (error) {
      logDaemonError("session-fallback", error)
      return
    }
    const tab = ctx.tabs?.get(taskId).state?.tabs.find((t) => t.id === tabId)
    if (!tab || tab.kind !== "engine" || tab.ptyTask) return
    if (reason === "startup") {
      const last = ctx.engineEvents?.recent(taskId).findLast((event) => event.tabId === tabId)
      if (last ? last.kind !== "session-start" : tab.sessionId) return
    }
    const vendor = typeof tab.vendor === "string" ? tab.vendor : (task.vendor ?? ctx.runtime.defaultTaskVendor)
    if (!queue.some((e) => e.vendor === vendor) || ctx.gates.list({ taskId, status: "open" }).length) return
    const now = Date.now()
    const usage = ctx.quotaUsage.peek(vendor)
    const until =
      reason === "quota" ? (messageResetAt(note ?? "", now) ?? (usage && exhaustedResetAtMs(usage, now))) : null
    this.holds.set(vendor, until ?? now + 3600000)
    const choices = queue.filter((e) => {
      const quota = ctx.quotaUsage.peek(e.vendor)
      return (this.holds.get(e.vendor) ?? 0) <= now && !(quota && exhaustedResetAtMs(quota, now))
    })
    if (!choices.length) return
    const attempt = this.handoff(ctx, taskId, tabId, choices, reason).catch((error) => {
      logDaemonError("session-fallback", error)
      return false
    })
    void attempt.finally(() => this.attempts.delete(key))
    this.attempts.set(key, attempt)
    return attempt
  }

  private async handoff(
    ctx: DaemonHandlerContext,
    taskId: string,
    tabId: string,
    choices: EngineChoice[],
    reason: Reason,
  ) {
    const available = new Set(await ctx.runtime.availableEngineIds())
    let cause = reason
    for (const target of choices) {
      if (!available.has(target.vendor)) continue
      const task = ctx.orch.getTask(taskId)
      if (!task || task.deletion || !ctx.runtime.invokeApi || ctx.gates.list({ taskId, status: "open" }).length)
        return false
      const state = ctx.activity.stateOf(taskId, tabId)
      if (state === "running" || state === "permission_needed") return false
      const params = {
        parent: taskId,
        "no-worktree": true,
        "no-dispatcher": true,
        command: target.vendor,
        ...(target.model ? { model: target.model } : {}),
      }
      const reply = await ctx.runtime.invokeApi("add", { ...params, "handoff-from": tabId }, ctx.daemon.socketPath)
      let child = reply.ok ? (reply.result as { taskId?: string })?.taskId : undefined
      if (!reply.ok && reply.error.code === "NO_CONVERSATION" && reason === "startup") {
        const tabs = ctx.tabs?.get(taskId).state?.tabs ?? []
        const source = tabs.find((t) => t.id === tabId)
        if (source?.kind !== "engine" || source.sessionId) return false
        const first = tabs.find((t) => t.kind === "engine")?.id === tabId
        const prompt =
          typeof source.initialPrompt === "string"
            ? source.initialPrompt.trim()
            : first && !source.spawned
              ? task.prompt
              : undefined
        const created = await ctx.orch.spawnChildTask({
          parentTaskId: taskId,
          worktree: false,
          title: task.title,
          vendor: target.vendor,
          command: target.vendor,
          model: target.model,
          prompt,
        })
        child = created.task.id
        const opened = prompt
          ? await ctx.runtime.invokeApi("send", { "task-id": child, plain: true, prompt }, ctx.daemon.socketPath)
          : await ctx.runtime.invokeApi(
              "tab-new",
              { "task-id": child, kind: "engine", command: target.vendor },
              ctx.daemon.socketPath,
            )
        if (!opened.ok) return false
      }
      if (child) {
        ctx.tabs?.apply(taskId, [{ op: "patch", id: tabId, set: { fallbackChildId: child } }])
        ctx.inbox.notifyEngineSwitch(task.title, [target.vendor, target.model].filter(Boolean).join(":"), cause, child)
        return true
      }
      if (reply.ok) return false
      if (
        reply.error.taskId ||
        reply.error.childTaskId ||
        !["ENGINE_NOT_RUNNING", "ENGINE_NOT_INSTALLED", "ENGINE_LIMIT"].includes(reply.error.code)
      ) {
        logDaemonError("session-fallback", new Error(reply.error.code))
        return false
      }
      this.holds.set(target.vendor, Date.now() + 3600000)
      cause = "startup"
    }
    return false
  }
}
