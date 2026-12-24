import { randomUUID } from "node:crypto"
import type { ChannelName } from "../../contracts/channels.ts"
import { mayHaveLanded } from "../../contracts/protocol.ts"
import { ptyScopeFor } from "../../pty/pty-alias.ts"
import { PUSH_LIMITS, PushThrottle } from "../../runtime/push-throttle.ts"
import { displayTaskTitle } from "../../tasks/serialize-task.ts"
import { objectPayload, optionalBoolean, optionalString, requireNumber, requireString } from "../handler-validators.ts"
import type { DaemonRequestHandler } from "../handlers.ts"
import { senderOf } from "./handlers-dispatch.ts"

const PROMPT_DEFAULT_TIMEOUT_MS = 120_000
const PROMPT_MAX_TIMEOUT_MS = 600_000
const TAB_CLOSE_TUI_TIMEOUT_MS = 750
const pushThrottle = new PushThrottle()

function reaches(ctx: Parameters<DaemonRequestHandler["handle"]>[1], channel: ChannelName): boolean {
  return ctx.daemon.hasSubscribersFor?.(channel) ?? true
}

export const UI_HANDLERS: readonly DaemonRequestHandler[] = [
  {
    name: "session.deliver",
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      const text = requireString(payload, "text")
      const tabId = optionalString(payload, "tabId")
      const source = optionalString(payload, "source")
      if (source !== undefined && source !== "note" && source !== "dispatcher") {
        throw new Error('source must be "note" or "dispatcher"')
      }
      const task = ctx.orch.getTask(taskId)
      if (!task) throw new Error(`task not found: ${taskId}`)
      const scope = ptyScopeFor(ctx.orch.listTasks(), task.id)
      const outcome = task.worktreePath
        ? await (tabId === undefined
            ? ctx.runtime.deliverPromptToLiveEngineDetailed(
                { id: task.id, vendor: task.vendor, command: task.command, worktreePath: task.worktreePath, scope },
                text,
              )
            : ctx.runtime.deliverPromptToLiveEngineTabDetailed(
                {
                  id: task.id,
                  tabId,
                  vendor: task.vendor,
                  command: task.command,
                  worktreePath: task.worktreePath,
                  scope,
                },
                text,
              )
          ).catch((err: unknown) => {
            if (mayHaveLanded(err)) throw err
            return { outcome: "no-session" } as const
          })
        : ({ outcome: "no-session" } as const)
      const broadcast = outcome.outcome === "no-session"
      if (broadcast) {
        ctx.bus.publish("session.deliver", {
          taskId,
          text,
          ...(tabId !== undefined ? { tabId } : {}),
          at: Date.now(),
          source: source ?? "dispatcher",
        })
      }
      if (source !== "note") {
        ctx.dispatches?.record({
          kind: "dispatch",
          from: senderOf(payload),
          to: { taskId, tabId: "tabId" in outcome ? outcome.tabId : (tabId ?? null) },
          promptHead: text,
          delivered: outcome.outcome === "delivered",
          ...(outcome.outcome === "delivered"
            ? {}
            : { reason: outcome.outcome === "no-session" ? "broadcast" : outcome.outcome }),
        })
      }
      ctx.mods?.handleUiReport({
        kind: "message.delivered",
        taskId,
        detail: {
          source: source ?? "dispatcher",
          ...(tabId !== undefined ? { tabId } : {}),
          length: text.length,
          clients: ctx.daemon.clientCount(),
        },
      })
      if (outcome.outcome === "delivered") {
        return { ok: true, delivered: true, tabId: outcome.tabId, clients: ctx.daemon.clientCount() }
      }
      if (outcome.outcome === "no-engine") {
        return {
          ok: true,
          delivered: false,
          reason: "no-engine",
          tabId: outcome.tabId,
          clients: ctx.daemon.clientCount(),
        }
      }
      return {
        ok: true,
        delivered: false,
        reason: broadcast ? "broadcast" : outcome.outcome,
        clients: ctx.daemon.clientCount(),
      }
    },
  },
  {
    name: "ui.reportEvent",
    async handle(payload, ctx) {
      const kind = requireString(payload, "kind")
      if (!kind.match(/^(file\.(will-open|opened|closed)|task\.opened|project\.opened|tab\.(opened|closed))$/)) {
        throw new Error(`unknown ui event kind: ${kind}`)
      }
      const taskId = optionalString(payload, "taskId")
      const detail = payload.detail
      const eventDetail =
        detail && typeof detail === "object" && !Array.isArray(detail) ? (detail as Record<string, unknown>) : undefined
      if (kind === "tab.closed" && taskId) {
        const closedTabId = eventDetail?.tabId
        if (typeof closedTabId === "string" && closedTabId) {
          for (const { taskId: owner, tabId } of ctx.activity.replaySnapshot?.() ?? [])
            if (owner === taskId && tabId?.startsWith(`${closedTabId}::`)) ctx.activity.clearTab(taskId, tabId)
          ctx.activity.clearTab(taskId, closedTabId)
          void ctx.openTurns?.close(taskId, closedTabId)
          ctx.graphics?.clearTab(taskId, closedTabId)
        }
      }
      ctx.mods?.handleUiReport({
        kind: kind as import("../../../mods/manifest.ts").ModEventName,
        ...(taskId ? { taskId } : {}),
        ...(eventDetail ? { detail: eventDetail } : {}),
      })
      return {}
    },
  },
  {
    name: "ui.prompt",
    blocking: true,
    async handle(payload, ctx) {
      const broker = ctx.prompts
      if (!broker) throw new Error("prompt broker unavailable")
      const title = requireString(payload, "title")
      if (!reaches(ctx, "ui.prompt")) return { cancelled: true, reason: "no-gui" }
      const placeholder = optionalString(payload, "placeholder")
      const initial = optionalString(payload, "initial")
      const rawTimeout = (payload as { timeoutMs?: unknown }).timeoutMs
      const timeoutMs = Math.min(
        typeof rawTimeout === "number" && rawTimeout >= 1000 ? rawTimeout : PROMPT_DEFAULT_TIMEOUT_MS,
        PROMPT_MAX_TIMEOUT_MS,
      )
      const promptId = randomUUID()
      const result = broker.create(promptId, timeoutMs)
      ctx.bus.publish("ui.prompt", {
        promptId,
        title,
        ...(placeholder ? { placeholder } : {}),
        ...(initial ? { initial } : {}),
        at: Date.now(),
        timeoutMs,
      })
      return await result
    },
  },
  {
    name: "ui.promptReply",
    async handle(payload, ctx) {
      const broker = ctx.prompts
      if (!broker) throw new Error("prompt broker unavailable")
      const promptId = requireString(payload, "promptId")
      const value = optionalString(payload, "value")
      const settled = broker.settle(
        promptId,
        value !== undefined ? { value } : { cancelled: true, reason: "cancelled" },
      )
      return { ok: settled }
    },
  },
  {
    name: "mod.press",
    async handle(payload, ctx) {
      const mod = requireString(payload, "plugin")
      const pane = requireString(payload, "pane")
      const key = requireString(payload, "key")
      const outcome = ctx.mods?.pressMod(mod, pane, key) ?? "no-mod"
      return outcome === "sent" ? { ok: true } : { ok: false, reason: outcome }
    },
  },
  {
    name: "mod.submit",
    async handle(payload, ctx) {
      const mod = requireString(payload, "plugin")
      const pane = requireString(payload, "pane")
      const key = requireString(payload, "key")
      const value = (payload as { value?: unknown }).value
      if (typeof value !== "string") throw new Error("value must be a string")
      const outcome = ctx.mods?.submitMod(mod, pane, key, value) ?? "no-mod"
      return outcome === "sent" ? { ok: true } : { ok: false, reason: outcome }
    },
  },
  {
    name: "tab.open",
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      const title = requireString(payload, "title")
      const argv = (payload as { argv?: unknown }).argv
      if (!Array.isArray(argv) || argv.length === 0 || !argv.every((a) => typeof a === "string" && a.length > 0)) {
        throw new Error("argv must be a non-empty array of strings")
      }
      if (!ctx.orch.getTask(taskId)) throw new Error(`task not found: ${taskId}`)
      const placement = optionalString(payload, "placement")
      const direction = optionalString(payload, "direction")
      const tabId = optionalString(payload, "tabId")
      ctx.bus.publish("tab.open", {
        taskId,
        argv,
        title,
        ...(tabId !== undefined ? { tabId } : {}),
        ...(placement === "tab" || placement === "split" ? { placement } : {}),
        ...(direction === "right" || direction === "down" ? { direction } : {}),
        at: Date.now(),
      })
      return { ok: true, clients: ctx.daemon.clientCount(), reached: reaches(ctx, "tab.open") }
    },
  },
  {
    name: "tab.close",
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      const title = requireString(payload, "title")
      const tabId = optionalString(payload, "tabId")
      if (!ctx.orch.getTask(taskId)) throw new Error(`task not found: ${taskId}`)
      ctx.bus.publish("tab.close", {
        taskId,
        title,
        ...(tabId !== undefined ? { tabId } : {}),
        at: Date.now(),
      })
      return { ok: true, clients: ctx.daemon.clientCount(), reached: reaches(ctx, "tab.close") }
    },
  },
  {
    name: "terminalTab.close",
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      const tabId = requireString(payload, "tabId")
      if (!ctx.orch.getTask(taskId)) throw new Error(`task not found: ${taskId}`)
      const broker = ctx.tabCloses
      if (!broker || ctx.daemon.guiCount() === 0) return { ok: true, handled: false }

      const requestId = randomUUID()
      const handled = broker.create(requestId, TAB_CLOSE_TUI_TIMEOUT_MS)
      ctx.bus.publish("tab.close", {
        kind: "terminal-tab",
        taskId,
        tabId,
        requestId,
        at: Date.now(),
      })
      return { ok: true, handled: await handled }
    },
  },
  {
    name: "terminalTab.closeReply",
    handle(payload, ctx) {
      const requestId = requireString(payload, "requestId")
      const closed = optionalBoolean(payload, "closed") ?? false
      return { ok: ctx.tabCloses?.settle(requestId, closed) ?? false }
    },
  },
  {
    name: "terminalTab.rename",
    handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      const tabId = requireString(payload, "tabId")
      const title = optionalString(payload, "title") ?? ""
      if (!ctx.orch.getTask(taskId)) throw new Error(`task not found: ${taskId}`)
      ctx.bus.publish("tab.rename", { taskId, tabId, title, at: Date.now() })
      return { ok: true, clients: ctx.daemon.clientCount() }
    },
  },
  {
    name: "terminalTab.add",
    handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      const tab = objectPayload(payload.tab)
      if (typeof tab.id !== "string" || typeof tab.kind !== "string") {
        throw new Error("tab must be an object with a string id and kind")
      }
      if (!ctx.orch.getTask(taskId)) throw new Error(`task not found: ${taskId}`)
      ctx.bus.publish("tab.add", { taskId, tab, at: Date.now() })
      return { ok: true, clients: ctx.daemon.clientCount() }
    },
  },
  {
    name: "notice.send",
    async handle(payload, ctx) {
      const title = requireString(payload, "title")
      const body = optionalString(payload, "body")
      const kind = optionalString(payload, "kind") ?? "done"
      if (kind.trim() === "") throw new Error("kind must be a non-empty string")
      const taskId = optionalString(payload, "taskId")
      if (taskId !== undefined && !ctx.orch.getTask(taskId)) throw new Error(`task not found: ${taskId}`)
      const sender = senderOf(payload)
      const senderTask = sender ? ctx.orch.getTask(sender.taskId) : undefined
      const source = optionalString(payload, "source") ?? (senderTask ? displayTaskTitle(senderTask) : undefined)
      const at = Date.now()
      const pushed = optionalBoolean(payload, "push") === true ? pushThrottle.take(source ?? "", at) : undefined
      ctx.bus.publish("notice.event", { title, body, kind, taskId, at, source, ...(pushed ? { push: true } : {}) })
      const throttled = `at most ${PUSH_LIMITS.perSource} pushes per sender and ${PUSH_LIMITS.total} in total per hour`
      return {
        ok: true,
        clients: ctx.daemon.clientCount(),
        ...(pushed === undefined ? {} : { pushed }),
        ...(pushed === false ? { throttled } : {}),
      }
    },
  },
  {
    name: "note.file",
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      const text = requireString(payload, "text")
      const author = ctx.orch.getTask(taskId)
      if (!author) throw new Error(`task not found: ${taskId}`)
      const label = displayTaskTitle(author) || taskId
      const persisted =
        (await ctx.notes
          ?.append(author.repo, { at: new Date().toISOString(), text, taskId, author: label })
          .then(() => true)
          .catch(() => false)) ?? false
      ctx.mods?.handleUiReport({
        kind: "note.filed",
        taskId,
        detail: {
          repo: author.repo,
          author: label,
          text: text.length > 512 ? `${text.slice(0, 512)}…` : text,
          length: text.length,
          persisted,
        },
      })
      return { ok: true, persisted }
    },
  },
  {
    name: "note.list",
    async handle(payload, ctx) {
      const repo = requireString(payload, "repo")
      return { notes: (await ctx.notes?.list(repo)) ?? [] }
    },
  },
  {
    name: "note.delete",
    async handle(payload, ctx) {
      const repo = requireString(payload, "repo")
      const id = requireNumber(payload, "id")
      return { deleted: (await ctx.notes?.remove(repo, id)) ?? false }
    },
  },
]
