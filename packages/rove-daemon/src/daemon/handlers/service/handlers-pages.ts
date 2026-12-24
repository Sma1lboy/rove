import { isAbsolute } from "node:path"
import { PAGES_SERVER_KEY, type PagesConfig, type PagesStore, pagesConfig } from "../../stores/pages.ts"
import { optionalString, requireString } from "../handler-validators.ts"
import type { DaemonHandlerContext, DaemonRequestHandler } from "../handlers.ts"
import { limitToWorktree } from "../worktree/file-limit.ts"

export function pagesOf(ctx: DaemonHandlerContext): PagesStore {
  if (!ctx.pages) throw new Error("UNSUPPORTED: this daemon keeps no pages")
  return ctx.pages
}

export const pageServerOrNull = (ctx: DaemonHandlerContext): PagesConfig | null =>
  pagesConfig((key) => ctx.runtime.getPersistedString(key))

export function pageServer(ctx: DaemonHandlerContext): PagesConfig {
  const config = pageServerOrNull(ctx)
  if (!config)
    throw new Error(
      `PAGES_NOT_CONFIGURED: set ${PAGES_SERVER_KEY} in state.json to the address of a page server (docs/SHARING.md)`,
    )
  return config
}

export const PAGE_HANDLERS: readonly DaemonRequestHandler[] = [
  {
    name: "page.publish",
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      const task = ctx.orch.getTask(taskId)
      if (!task) throw new Error(`task not found: ${taskId}`)
      const file = requireString(payload, "file")
      if (!isAbsolute(file)) throw new Error("file must be an absolute path")
      await limitToWorktree(ctx, task.worktreePath || task.repo, file)
      const config = pageServer(ctx)
      const title = optionalString(payload, "title")
      const page = await pagesOf(ctx).publish(config, {
        taskId,
        tabId: optionalString(payload, "tabId") ?? null,
        file,
        ...(typeof payload.html === "string" ? { html: payload.html } : {}),
        ...(title ? { title } : {}),
      })
      const { seen: _seen, ...shown } = page
      return { page: shown }
    },
  },
  {
    name: "page.list",
    handle(payload, ctx) {
      return {
        pages: pagesOf(ctx)
          .list(optionalString(payload, "taskId"))
          .map(({ seen: _seen, ...page }) => page),
      }
    },
  },
]
