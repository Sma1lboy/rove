import { isAbsolute } from "node:path"
import { PAGES_SERVER_KEY, type PagesStore, pagesConfig } from "../../stores/pages.ts"
import { optionalString, requireString } from "../handler-validators.ts"
import type { DaemonHandlerContext, DaemonRequestHandler } from "../handlers.ts"

function storeOf(ctx: DaemonHandlerContext): PagesStore {
  if (!ctx.pages) throw new Error("UNSUPPORTED: this daemon keeps no pages")
  return ctx.pages
}

export const PAGE_HANDLERS: readonly DaemonRequestHandler[] = [
  {
    name: "page.publish",
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      if (!ctx.orch.getTask(taskId)) throw new Error(`task not found: ${taskId}`)
      const file = requireString(payload, "file")
      if (!isAbsolute(file)) throw new Error("file must be an absolute path")
      const config = pagesConfig((key) => ctx.runtime.getPersistedString(key))
      if (!config)
        throw new Error(
          `PAGES_NOT_CONFIGURED: set ${PAGES_SERVER_KEY} in state.json to the address of a page server (docs/PAGES.md)`,
        )
      const title = optionalString(payload, "title")
      const page = await storeOf(ctx).publish(config, {
        taskId,
        tabId: optionalString(payload, "tabId") ?? null,
        file,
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
        pages: storeOf(ctx)
          .list(optionalString(payload, "taskId"))
          .map(({ seen: _seen, ...page }) => page),
      }
    },
  },
]
