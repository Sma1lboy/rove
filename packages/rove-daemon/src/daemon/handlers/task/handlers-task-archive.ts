import { logDaemonError } from "../../infra/crash-log.ts"
import { teardownScope } from "../../pty/pty-alias.ts"

import { subtreeIds, withOwnedCheckouts } from "../../../task-tree.ts"
import { optionalBoolean, requireString } from "../handler-validators.ts"
import type { DaemonRequestHandler } from "../handlers.ts"

const ENGINE_BUSY: Readonly<Record<string, true>> = { running: true, permission_needed: true }

export const ARCHIVE_HANDLERS: readonly DaemonRequestHandler[] = [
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
      const ids = withOwnedCheckouts(before, promote ? [taskId] : subtreeIds(before, taskId))
      if (archived && optionalBoolean(payload, "force") !== true) {
        const busy = ids.filter((id) => ENGINE_BUSY[ctx.activity.stateOf(id, null) ?? "idle"] === true)
        if (busy.length > 0) {
          throw new Error(
            `TASK_BUSY: ${busy.length === 1 ? "an engine is" : `${busy.length} engines are`} still working or waiting on you in ${busy.join(", ")}; archive would stop it. Pass force to archive anyway.`,
          )
        }
      }
      if (promote) await ctx.orch.promoteChildren(taskId)
      for (const id of ids) await ctx.orch.setArchived(id, archived)
      if (archived) {
        const tasks = ctx.orch.listTasks()
        const leaving = new Set(ids)
        for (const id of ids) {
          await ctx.runtime
            .tearDownTaskSession(id, teardownScope(tasks, id, leaving))
            .catch((err) => logDaemonError("task-archive-session-teardown", err))
        }
      }
      ctx.inbox.publish()
      return { archived: ids }
    },
  },
]
