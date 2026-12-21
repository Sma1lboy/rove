import { existsSync } from "node:fs"
import { isAbsolute, join } from "node:path"
import { startFileWatchTrigger } from "@sma1lboy/rove-daemon/daemon/automations/file-watch-trigger.ts"
import {
  type ModWidget,
  currentModPlatform,
  readModManifest,
  supportsPlatform,
} from "@sma1lboy/rove-daemon/mods/manifest.ts"
import { modConfigDir } from "@sma1lboy/rove-daemon/mods/mod-paths.ts"
import { loadModRegistry } from "@sma1lboy/rove-daemon/mods/registry.ts"
import { WidgetError, readWidgetLayout, runWidget, widgetWatchPaths } from "@sma1lboy/rove-daemon/mods/widget-run.ts"
import type { WidgetLayoutFile, WidgetValues } from "@sma1lboy/rove-mod-sdk/contract"

const MINUTE_MS = 60_000
const RERUN_BEFORE_EXPIRY = 0.8
export const WIDGET_SETTLE_MS = 500

export interface DeclaredWidget {
  readonly key: string
  readonly modId: string
  readonly modName: string
  readonly modRoot: string
  readonly widget: ModWidget
}

export interface WidgetRunEnv {
  readonly homeDir?: string
  readonly socketPath: string
  readonly binPath: string
}

export interface WidgetReading {
  readonly file?: WidgetLayoutFile
  readonly values?: WidgetValues
  readonly at?: number
  readonly error?: string
}

export function enabledModRoots(homeDir?: string): string[] {
  return loadModRegistry(homeDir)
    .mods.filter((mod) => mod.enabled)
    .map((mod) => mod.root)
}

export function declaredWidgets(homeDir?: string): DeclaredWidget[] {
  const platform = currentModPlatform()
  return enabledModRoots(homeDir).flatMap((modRoot) => {
    try {
      const { manifest } = readModManifest(modRoot)
      return manifest.widgets
        .filter((widget) => supportsPlatform(widget, manifest, platform))
        .map((widget) => ({
          key: `${manifest.id}.${widget.id}`,
          modId: manifest.id,
          modName: manifest.name,
          modRoot,
          widget,
        }))
    } catch {
      return []
    }
  })
}

export class LiveWidget {
  reading: WidgetReading = {}
  private running: Promise<void> | null = null
  private again = false
  private stopped = false
  private readonly kills = new Set<() => void>()
  private readonly timer: ReturnType<typeof setInterval>
  private readonly unwatch: readonly (() => void)[]

  constructor(
    readonly declared: DeclaredWidget,
    private readonly env: WidgetRunEnv,
    private readonly onChange: () => void,
  ) {
    const { modId, modRoot, widget } = declared
    const scripts = widget.command.filter((arg) => !isAbsolute(arg) && existsSync(join(modRoot, arg)))
    const paths = [
      ...[widget.layout, ...scripts].map((path) => join(modRoot, path)),
      join(modConfigDir(modId, env.homeDir), ".env"),
      ...widgetWatchPaths(modId, widget, env.homeDir),
    ]
    this.unwatch = paths.map((filePath) =>
      startFileWatchTrigger({
        filePath,
        debounceMs: WIDGET_SETTLE_MS,
        onTrigger: () => void this.refresh(),
        onError: () => {},
      }),
    )
    const every = Math.min(widget.everyMinutes ?? Number.POSITIVE_INFINITY, widget.maxAgeMinutes * RERUN_BEFORE_EXPIRY)
    this.timer = setInterval(() => void this.refresh(), every * MINUTE_MS)
    this.timer.unref?.()
    void this.refresh()
  }

  refresh(): Promise<void> {
    this.again = true
    this.running ??= this.drain().finally(() => {
      this.running = null
    })
    return this.running
  }

  stop(): void {
    this.stopped = true
    clearInterval(this.timer)
    for (const off of this.unwatch) off()
    for (const kill of this.kills) kill()
  }

  private async drain(): Promise<void> {
    while (this.again && !this.stopped) {
      this.again = false
      const next = await this.read()
      if (this.stopped) return
      this.reading = next
      this.onChange()
    }
  }

  private async read(): Promise<WidgetReading> {
    const at = Date.now()
    const { modId, modRoot, widget } = this.declared
    try {
      const file = readWidgetLayout(modRoot, widget)
      return { file, values: await runWidget({ ...this.env, modId, modRoot, widget, inFlight: this.kills }), at }
    } catch (err) {
      const error = err instanceof WidgetError ? err.message : String(err)
      return { ...this.reading, error }
    }
  }
}
