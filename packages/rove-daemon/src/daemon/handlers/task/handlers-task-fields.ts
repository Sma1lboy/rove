import { TodoRefusedError, parseTodoOps } from "../../../task-notes.ts"
import { optionalBoolean, optionalString, requireString } from "../handler-validators.ts"
import type { DaemonRequestHandler } from "../handlers.ts"

export const FIELD_HANDLERS: readonly DaemonRequestHandler[] = [
  {
    name: "task.worktreeOnly",
    async handle(payload, ctx) {
      if (typeof payload.on !== "boolean") throw new Error("on must be a boolean")
      await ctx.orch.setWorktreeOnly(requireString(payload, "taskId"), payload.on)
      return {}
    },
  },
  {
    name: "task.pin",
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      await ctx.orch.setPinned(taskId, optionalBoolean(payload, "pinned"))
      return {}
    },
  },
  {
    name: "task.keep",
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      await ctx.orch.setKept(taskId, optionalBoolean(payload, "kept") ?? true)
      return {}
    },
  },
  {
    name: "task.group",
    async handle(payload, ctx) {
      const id = optionalString(payload, "groupId")?.trim()
      const title = optionalString(payload, "title")?.trim()
      if ((id ? 1 : 0) !== (title ? 1 : 0)) throw new Error("groupId and title go together; omit both to ungroup")
      if ((id?.length ?? 0) > 64 || (title?.length ?? 0) > 200) throw new Error("groupId or title is too long")
      await ctx.orch.setGroup(requireString(payload, "taskId"), id && title ? { id, title } : null)
      return {}
    },
  },
  {
    name: "task.connector",
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      const connector = payload.connector
      if (connector !== null && (typeof connector !== "string" || connector.trim() === ""))
        throw new Error("connector must be a non-empty string or null")
      await ctx.orch.setConnector(taskId, connector === null ? null : connector.trim())
      return {}
    },
  },
  {
    name: "task.autoFixCi",
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      const enabled = optionalBoolean(payload, "enabled")
      if (enabled === undefined) throw new Error("enabled must be a boolean")
      await ctx.orch.setAutoFixCi(taskId, enabled ? { attempts: 0 } : null)
      return {}
    },
  },
  {
    name: "task.notes",
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      const notes = typeof payload.notes === "string" ? payload.notes : undefined
      try {
        const ops = payload.ops === undefined ? undefined : parseTodoOps(payload.ops)
        return await ctx.orch.updateNotes(taskId, {
          ...(notes !== undefined ? { notes } : {}),
          ...(ops ? { ops } : {}),
        })
      } catch (err) {
        if (err instanceof TodoRefusedError) throw new Error(`${err.code}: ${err.message}`)
        throw err
      }
    },
  },
]
