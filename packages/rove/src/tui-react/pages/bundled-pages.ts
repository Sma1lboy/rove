import { unwatchFile, watchFile } from "node:fs"
import type { BuiltinModId } from "@sma1lboy/rove-daemon/plugins/builtin-mods"
import { builtinModsPath } from "@sma1lboy/rove-daemon/plugins/plugin-paths"
import { BUNDLED_PLUGINS, isBundledPluginInstalled } from "../../bundled-plugins"
import { pageHost } from "./host-api"
import { setPageSource } from "./registry"

export function registerBundledPlugins(installed: (id: BuiltinModId) => boolean = isBundledPluginInstalled): void {
  for (const plugin of BUNDLED_PLUGINS) {
    setPageSource(
      `bundled:${plugin.id}`,
      installed(plugin.id)
        ? plugin.pages.map((page) => ({
            id: `${plugin.id}.${page.id}`,
            title: () => page.title(pageHost),
            order: page.order,
            ...(page.action ? { action: page.action } : {}),
            component: page.factory(pageHost),
            pluginId: plugin.id,
          }))
        : [],
    )
  }
}

export function followBundledPlugins(): () => void {
  const path = builtinModsPath()
  const reload = () => registerBundledPlugins()
  watchFile(path, { interval: 2000, persistent: false }, reload)
  return () => unwatchFile(path, reload)
}
