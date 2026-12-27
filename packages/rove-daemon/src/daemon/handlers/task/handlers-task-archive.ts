import { logDaemonError } from "../../infra/crash-log.ts"
import { teardownScope } from "../../pty/pty-alias.ts"
import { sessionClosed } from "../../pty/pty-exit-watch.ts"

import { subtreeIds, withOwnedCheckouts } from "../../../task-tree.ts"
import type { ArchiveBlock, ArchivePreflightRow } from "../../contracts/archive-contracts.ts"
import { BOT_CHAT_CONNECTOR } from "../../contracts/bot-rows.ts"
import { tabResumes } from "../../quota/engine-idle-evict.ts"
import { optionalBoolean, requireString } from "../handler-validators.ts"
import type { DaemonHandlerContext, DaemonRequestHandler } from "../handlers.ts"

function archiveBlock(ctx: DaemonHandlerContext, id: string): ArchiveBlock | undefined {
  const state = ctx.activity.stateOf(id, null)
  if (state === "permission_needed" || ctx.gates.list({ taskId: id }).length > 0) return "waiting"
  if (state === "running") return "working"
  const tabs = ctx.tabs?.get(id).state?.tabs
  const held = ctx.promptQueue?.list(id).some((item) => !tabs || tabs.some((tab) => tab.id === item.tabId))
  return held ? "queued" : undefined
}

function liveTabs(ctx: DaemonHandlerContext, id: string) {
  const status = ctx.rowStatus?.list().tasks[id]?.tabs ?? {}
  return (ctx.tabs?.get(id).state?.tabs ?? []).filter((tab) => status[tab.id]?.alive)
}

async function stopBlock(
  ctx: DaemonHandlerContext,
  id: string,
): Promise<ArchiveBlock | "background-unknown" | undefined> {
  const blocked = archiveBlock(ctx, id)
  const task = ctx.orch.getTask(id)
  const engines = liveTabs(ctx, id).filter((tab) => tab.kind === "engine")
  if (blocked || !task || engines.length === 0) return blocked
  try {
    const running = await ctx.runtime.commandsRunning?.(task, engines)
    return running === "unknown" ? "background-unknown" : running ? "background" : undefined
  } catch (err) {
    logDaemonError("task-archive-background-check", err)
    return "unknown"
  }
}

async function preflightRow(ctx: DaemonHandlerContext, id: string): Promise<ArchivePreflightRow> {
  const blocked = await stopBlock(ctx, id)
  const vendor = ctx.orch.getTask(id)?.vendor
  const live = liveTabs(ctx, id)
  const lost = live.some(
    (tab) => tab.kind === "engine" && tab.spawned === true && !tabResumes(ctx.runtime, tab, vendor),
  )
  return {
    taskId: id,
    live: live.length,
    ...(blocked === "background-unknown" ? { backgroundUnknown: true } : blocked ? { blocked } : {}),
    ...(lost ? { lost: true } : {}),
  }
}

function stringList(value: unknown, name: string): string[] {
  if (!Array.isArray(value) || value.length === 0 || value.some((id) => typeof id !== "string"))
    throw new Error(`${name} must be a list of task ids`)
  return value as string[]
}

function farArchives(ctx: DaemonHandlerContext) {
  if (!ctx.farArchives) throw new Error("this daemon cannot archive on other computers")
  return ctx.farArchives
}

export const ARCHIVE_HANDLERS: readonly DaemonRequestHandler[] = [
  {
    name: "task.archiveFar",
    async handle(payload, ctx) {
      const taskIds = stringList(payload.taskIds, "taskIds")
      const on = (name: "promote" | "force" | "sure") =>
        optionalBoolean(payload, name) === true ? { [name]: true as const } : {}
      if (payload.promote === true && taskIds.length > 1) throw new Error("promote takes one task")
      await farArchives(ctx).submit({
        id: requireString(payload, "id"),
        machine: requireString(payload, "machine"),
        taskIds,
        ...on("promote"),
        ...on("force"),
        ...on("sure"),
      })
      return { ok: true }
    },
  },
  {
    name: "task.deleteFar",
    async handle(payload, ctx) {
      const taskIds = stringList(payload.taskIds, "taskIds")
      const cascade = optionalBoolean(payload, "cascade") === true
      if (cascade && taskIds.length > 1) throw new Error("cascade takes one task")
      await farArchives(ctx).submit({
        id: requireString(payload, "id"),
        machine: requireString(payload, "machine"),
        taskIds,
        remove: true,
        ...(cascade ? { cascade } : {}),
        ...(optionalBoolean(payload, "force") === true ? { force: true } : {}),
      })
      return { ok: true }
    },
  },
  {
    name: "task.archiveFarEnd",
    async handle(payload, ctx) {
      const id = requireString(payload, "id")
      if (optionalBoolean(payload, "undo") === true) await farArchives(ctx).undo(id)
      else await farArchives(ctx).seen(id)
      return { ok: true }
    },
  },
  {
    name: "task.archivePreflight",
    async handle(payload, ctx) {
      const before = ctx.orch.listTasks()
      const archived = new Set(before.filter((task) => task.archived).map((task) => task.id as string))
      const ids = new Set(
        stringList(payload.taskIds, "taskIds").flatMap((id) => withOwnedCheckouts(before, subtreeIds(before, id))),
      )
      const open = [...ids].filter((id) => !archived.has(id))
      const tasks: ArchivePreflightRow[] = []
      for (const id of open) tasks.push(await preflightRow(ctx, id))
      return { tasks }
    },
  },
  {
    name: "task.archive",
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      if (typeof payload.archived !== "boolean") throw new Error("archived must be a boolean")
      const { archived } = payload
      const task = ctx.orch.getTask(taskId)
      if (!task) throw new Error(`task not found: ${taskId}`)
      const promote = archived && optionalBoolean(payload, "promote") === true
      const before = ctx.orch.listTasks()
      const only = payload.only === undefined ? null : new Set(stringList(payload.only, "only"))
      const children = before.filter((row) => row.parentTaskId === taskId)
      const chats = children.filter((row) => row.connector === BOT_CHAT_CONNECTOR).map((row) => row.id as string)
      const ids = withOwnedCheckouts(before, promote ? [taskId, ...chats] : subtreeIds(before, taskId)).filter(
        (id) => !only || only.has(id),
      )
      const adopt = archived || payload.adopt === undefined ? [] : stringList(payload.adopt, "adopt")
      const promoted = promote ? children.map((row) => row.id as string).filter((id) => !chats.includes(id)) : []
      const stateOf = new Map(before.map((row) => [row.id as string, row.archived]))
      const changed = ids.filter((id) => stateOf.get(id) !== archived)
      if (archived && optionalBoolean(payload, "force") !== true) {
        const busy: string[] = []
        for (const id of ids) {
          const block = await stopBlock(ctx, id)
          if (block && block !== "background-unknown") busy.push(id)
        }
        if (busy.length > 0) {
          throw new Error(
            `TASK_BUSY: ${busy.length === 1 ? "a session is" : `${busy.length} sessions are`} still working, waiting on you, holding a queued prompt or running a background command: ${busy.join(", ")}; archive would stop it. Pass force to archive anyway.`,
          )
        }
      }
      if (promote) await ctx.orch.promoteChildren(taskId)
      for (const id of ids) await ctx.orch.setArchived(id, archived)
      if (adopt.length > 0) await ctx.orch.adoptChildren(taskId, adopt)
      if (archived) {
        const tasks = ctx.orch.listTasks()
        const leaving = new Set(ids)
        const end = sessionClosed(ctx.activity, (owner) => owner, ctx.openTurns)
        for (const id of ids) {
          try {
            await ctx.runtime.tearDownTaskSession(id, teardownScope(tasks, id, leaving))
            for (const { taskId: owner, tabId } of ctx.activity.replaySnapshot?.() ?? [])
              if (owner === id && tabId) end(`${id}::${tabId}`, Date.now())
            await ctx.openTurns?.closeTask(id)
          } catch (err) {
            logDaemonError("task-archive-session-teardown", err)
          }
        }
      }
      ctx.inbox.publish()
      return { archived: ids, changed, ...(promoted.length > 0 ? { promoted } : {}) }
    },
  },
]
