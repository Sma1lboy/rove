import { existsSync } from "node:fs"
import { resolve, sep } from "node:path"
import { pathToFileURL } from "node:url"
import { type ModPageError, modPageErrorState } from "@sma1lboy/rove-client/lib/page-errors.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { readModManifest } from "@sma1lboy/rove-daemon/mods/manifest.ts"
import { loadModRegistry } from "@sma1lboy/rove-daemon/mods/registry.ts"
import { isPageAction } from "../../tui/panes/sidebar/nav-core"
import { pageHost } from "./host-api"
import { type PageComponent, type PageEntry, replacePageSources } from "./registry"

export { modPageErrors } from "@sma1lboy/rove-client/lib/page-errors.ts"

let runtimeReady = false

async function ensureSharedRuntime(): Promise<void> {
  if (runtimeReady) return
  const { ensureRuntimePluginSupport } = await import("@opentui/react/runtime-plugin-support/configure")
  ensureRuntimePluginSupport()
  runtimeReady = true
}

async function importPage(root: string, entry: string): Promise<PageComponent> {
  const path = resolve(root, entry)
  if (!path.startsWith(`${resolve(root)}${sep}`)) throw new Error(`entry \`${entry}\` is outside the mod`)
  if (!existsSync(path)) throw new Error(`entry \`${entry}\` does not exist`)
  await ensureSharedRuntime()
  const mod = (await import(pathToFileURL(path).href)) as { default?: unknown }
  if (typeof mod.default !== "function") throw new Error("default export must be a page factory: (host) => Page")
  const made: unknown = mod.default(pageHost)
  const component = typeof made === "function" ? made : (made as { component?: unknown } | null)?.component
  if (typeof component !== "function") throw new Error("the page factory returned no component")
  return component as PageComponent
}

export async function loadModPages(homeDir?: string): Promise<void> {
  const byMod = new Map<string, PageEntry[]>()
  const failed: ModPageError[] = []
  let entries: ReturnType<typeof loadModRegistry>["mods"] = []
  try {
    entries = loadModRegistry(homeDir).mods
  } catch {}
  for (const entry of entries) {
    if (!entry.enabled) continue
    let pages: ReturnType<typeof readModManifest>["manifest"]["pages"]
    try {
      pages = readModManifest(entry.root).manifest.pages
    } catch {
      continue
    }
    const loaded: PageEntry[] = []
    for (const page of pages) {
      try {
        const component = await importPage(entry.root, page.entry)
        if (page.action !== undefined && !isPageAction(page.action)) {
          failed.push({
            modId: entry.id,
            pageId: page.id,
            message: `action \`${page.action}\` is not a page-open action; opens from the rail only`,
          })
        }
        const action = page.action !== undefined && isPageAction(page.action) ? page.action : undefined
        loaded.push({
          id: `${entry.id}.${page.id}`,
          title: () => page.title,
          order: page.order,
          ...(action ? { action } : {}),
          component,
          modId: entry.id,
        })
      } catch (err) {
        failed.push({ modId: entry.id, pageId: page.id, message: errorMessage(err) })
      }
    }
    byMod.set(entry.id, loaded)
  }
  replacePageSources("mod:", byMod)
  modPageErrorState.set(failed)
}
