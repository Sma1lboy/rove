import { unwatchFile, watchFile } from "node:fs"
import type { BuiltinModId } from "@sma1lboy/rove-daemon/mods/builtin-mods.ts"
import { builtinModsPath } from "@sma1lboy/rove-daemon/mods/mod-paths.ts"
import { BUNDLED_MODS, isBundledModInstalled } from "../../bundled-mods"
import { pageHost } from "./host-api"
import { setPageSource } from "./registry"

export function registerBundledMods(installed: (id: BuiltinModId) => boolean = isBundledModInstalled): void {
  for (const mod of BUNDLED_MODS) {
    setPageSource(
      `bundled:${mod.id}`,
      installed(mod.id)
        ? mod.pages.map((page) => ({
            id: `${mod.id}.${page.id}`,
            title: () => page.title(pageHost),
            order: page.order,
            ...(page.action ? { action: page.action } : {}),
            component: page.factory(pageHost),
            modId: mod.id,
          }))
        : [],
    )
  }
}

export function followBundledMods(): () => void {
  const path = builtinModsPath()
  const reload = () => registerBundledMods()
  watchFile(path, { interval: 2000, persistent: false }, reload)
  return () => unwatchFile(path, reload)
}
