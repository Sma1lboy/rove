import { homedir } from "node:os"
import { samePath } from "../../../path-identity.ts"
import { serializeTask } from "../../tasks/serialize-task.ts"
import { optionalBoolean, optionalString, optionalVendor, requireString } from "../handler-validators.ts"
import type { DaemonRequestHandler } from "../handlers.ts"
import { payloadDispatcher, recordAddDispatch } from "./add-dispatch.ts"

export const SCRATCH_HANDLERS: readonly DaemonRequestHandler[] = [
  {
    name: "task.openDir",
    async handle(payload, ctx) {
      const dir = requireString(payload, "dir")
      const noProject = optionalBoolean(payload, "noProject") || optionalBoolean(payload, "scratch")
      const dispatcher = payloadDispatcher(payload)
      const task = await ctx.orch.openDirectoryTask({
        id: optionalString(payload, "id"),
        dir,
        vendor: optionalVendor(payload, "vendor"),
        noProject,
        ownFolder: noProject && !optionalBoolean(payload, "shell") && samePath(dir, homedir()),
        title: optionalString(payload, "title"),
        model: optionalString(payload, "model"),
        modelEffort: optionalString(payload, "effort"),
        profile: optionalString(payload, "profile"),
        parentTaskId: optionalString(payload, "parentTaskId"),
        dispatcher,
        ...(optionalBoolean(payload, "remote") ? { workspace: { backend: "remote" as const } } : {}),
      })
      recordAddDispatch(ctx, dispatcher, task)
      return { taskId: task.id, task: serializeTask(task) }
    },
  },
]
