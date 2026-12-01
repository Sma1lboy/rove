import { resolveSessionShell } from "../daemon/platform-shell.js"
import { buildPluginEnv } from "./env.ts"
import { type PluginPane, currentPluginPlatform, readPluginManifest, supportsPlatform } from "./manifest.ts"
import { loadPluginRegistry } from "./registry.ts"

export interface PaneLaunch {
  readonly pluginId: string
  readonly paneId: string
  readonly title: string
  readonly placement: "split" | "tab"
  readonly argv: readonly string[]
}

export interface PaneLaunchOpts {
  readonly homeDir?: string
  readonly socketPath: string
  readonly binPath: string
  readonly taskId?: string
}

export function shq(s: string): string {
  return `'${s.replace(/'/g, "'\\''")}'`
}

export function buildPaneArgv(
  pluginId: string,
  pluginRoot: string,
  pane: PluginPane,
  opts: PaneLaunchOpts,
): readonly string[] {
  const env = buildPluginEnv({
    homeDir: opts.homeDir,
    socketPath: opts.socketPath,
    binPath: opts.binPath,
    pluginId,
    pluginRoot,
    extra: {
      ROVE_PLUGIN_ENTRYPOINT_ID: pane.id,
      ...(opts.taskId ? { ROVE_PLUGIN_TASK_ID: opts.taskId } : {}),
    },
  })
  const pairs = Object.entries(env).filter(([k]) => k.startsWith("ROVE_") || k.startsWith("ROVE_")) as [
    string,
    string,
  ][]
  const command = pane.command.map((a) => a.replace(/\$\{?(?:ROVE|ROVE)_PLUGIN_ROOT\}?/g, pluginRoot))
  const script = `exec env ${pairs.map(([k, v]) => shq(`${k}=${v}`)).join(" ")} ${command.map(shq).join(" ")}`
  return [resolveSessionShell(), "-ilc", script]
}

export function listPaneLaunches(opts: PaneLaunchOpts): PaneLaunch[] {
  const platform = currentPluginPlatform()
  const out: PaneLaunch[] = []
  for (const entry of loadPluginRegistry(opts.homeDir).plugins) {
    if (!entry.enabled) continue
    try {
      const { manifest } = readPluginManifest(entry.root)
      if (!supportsPlatform({}, manifest, platform)) continue
      for (const pane of manifest.panes) {
        if (!supportsPlatform(pane, manifest, platform)) continue
        out.push({
          pluginId: entry.id,
          paneId: pane.id,
          title: pane.title,
          placement: pane.placement,
          argv: buildPaneArgv(entry.id, entry.root, pane, opts),
        })
      }
    } catch {}
  }
  return out
}
