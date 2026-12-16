import { resolveSessionShell } from "../daemon/infra/platform-shell.js"
import { buildModEnv } from "./env.ts"
import { type ModPane, currentModPlatform, readModManifest, supportsPlatform } from "./manifest.ts"
import { loadModRegistry } from "./registry.ts"

export interface PaneLaunch {
  readonly modId: string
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

export function buildPaneArgv(modId: string, modRoot: string, pane: ModPane, opts: PaneLaunchOpts): readonly string[] {
  const env = buildModEnv({
    homeDir: opts.homeDir,
    socketPath: opts.socketPath,
    binPath: opts.binPath,
    modId,
    modRoot,
    extra: {
      ROVE_MOD_ENTRYPOINT_ID: pane.id,
      ...(opts.taskId ? { ROVE_MOD_TASK_ID: opts.taskId } : {}),
    },
  })
  const pairs = Object.entries(env).filter(([k]) => k.startsWith("ROVE_") || k.startsWith("ROVE_")) as [
    string,
    string,
  ][]
  const command = pane.command.map((a) => a.replace(/\$\{?(?:ROVE|ROVE)_MOD_ROOT\}?/g, modRoot))
  const script = `exec env ${pairs.map(([k, v]) => shq(`${k}=${v}`)).join(" ")} ${command.map(shq).join(" ")}`
  return [resolveSessionShell(), "-ilc", script]
}

export function listPaneLaunches(opts: PaneLaunchOpts): PaneLaunch[] {
  const platform = currentModPlatform()
  const out: PaneLaunch[] = []
  for (const entry of loadModRegistry(opts.homeDir).mods) {
    if (!entry.enabled) continue
    try {
      const { manifest } = readModManifest(entry.root)
      if (!supportsPlatform({}, manifest, platform)) continue
      for (const pane of manifest.panes) {
        if (!supportsPlatform(pane, manifest, platform)) continue
        out.push({
          modId: entry.id,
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
