import { ProjectDocs, docProject } from "../../stores/project-docs.ts"
import { optionalString, requireString } from "../handler-validators.ts"
import type { DaemonHandlerContext, DaemonRequestHandler } from "../handlers.ts"

function open(payload: Record<string, unknown>, ctx: DaemonHandlerContext) {
  const taskId = requireString(payload, "taskId")
  const task = ctx.orch.getTask(taskId)
  if (!task) throw new Error(`task not found: ${taskId}`)
  return { docs: new ProjectDocs(ctx.daemon.homeDir), project: docProject(task) }
}

function textOf(payload: Record<string, unknown>): string {
  if (typeof payload.text !== "string") throw new Error("text must be a string")
  return payload.text
}

export const DOC_HANDLERS: readonly DaemonRequestHandler[] = [
  {
    name: "doc.list",
    handle(payload, ctx) {
      const { docs, project } = open(payload, ctx)
      return docs.list(project)
    },
  },
  {
    name: "doc.read",
    handle(payload, ctx) {
      const { docs, project } = open(payload, ctx)
      return { doc: docs.read(project, payload.name, optionalString(payload, "known")) }
    },
  },
  {
    name: "doc.write",
    handle(payload, ctx) {
      const { docs, project } = open(payload, ctx)
      return docs.write(project, payload.name, textOf(payload), optionalString(payload, "base") ?? null)
    },
  },
  {
    name: "doc.create",
    handle(payload, ctx) {
      const { docs, project } = open(payload, ctx)
      return docs.create(project, payload.name, payload.text === undefined ? "" : textOf(payload))
    },
  },
  {
    name: "doc.rename",
    handle(payload, ctx) {
      const { docs, project } = open(payload, ctx)
      return docs.rename(project, payload.name, payload.to)
    },
  },
  {
    name: "doc.remove",
    handle(payload, ctx) {
      const { docs, project } = open(payload, ctx)
      return docs.remove(project, payload.name)
    },
  },
  {
    name: "doc.restore",
    handle(payload, ctx) {
      const { docs, project } = open(payload, ctx)
      return docs.restore(project, payload.trash)
    },
  },
]
