import { readdirSync, statSync } from "node:fs"
import { dirname, extname, join, resolve } from "node:path"
import type { ChannelEvent } from "../daemon/event-bus.ts"
import { type PluginEvent, PluginEventReducer, lifecycleEventFor } from "./events.ts"
import { type HookKillSet, type HookKind, runPluginHook } from "./hook-run.ts"
import {
  type PluginCommandSpec,
  type PluginEventName,
  type PluginManifest,
  currentPluginPlatform,
  pluginManifestPath,
  readPluginManifest,
  supportsPlatform,
} from "./manifest.ts"
import { ModHost, type ModPressOutcome, type ModSpec } from "./mod-host.ts"
import { pluginRegistryPath } from "./plugin-paths.ts"
import { loadPluginRegistry } from "./registry.ts"

export interface PluginHostOptions {
  readonly homeDir?: string
  readonly socketPath: string
  readonly binPath: string
  readonly log?: (line: string) => void
  readonly publishMods?: (panes: readonly import("@sma1lboy/rove-plugin-sdk/contract").ModPaneView[]) => void
}

interface LoadedPlugin {
  readonly manifest: PluginManifest
  readonly root: string
}

const RELOAD_DEBOUNCE_MS = 150
const REGISTRY_POLL_MS = 200

function fileStamp(path: string | null): string {
  if (!path) return "absent"
  try {
    const s = statSync(path, { bigint: true })
    return `${s.mtimeNs}:${s.size}:${s.ino}`
  } catch {
    return "absent"
  }
}

function siblingStamps(path: string): string {
  try {
    if (!statSync(path).isFile()) return ""
    const dir = dirname(path)
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && extname(entry.name) === extname(path))
      .map((entry) => `${entry.name}=${fileStamp(join(dir, entry.name))}`)
      .join(",")
  } catch {
    return ""
  }
}

function modSourceStamp(root: string, mod: PluginCommandSpec): string {
  return mod.command
    .map((arg) => resolve(root, arg))
    .map((path) => `${fileStamp(path)}[${path.startsWith(root) ? siblingStamps(path) : ""}]`)
    .join("|")
}

interface PluginHostBus {
  onPublish(sink: (event: ChannelEvent) => void): () => void
  snapshot(): ChannelEvent[]
  publish?(
    channel: "mod.ui",
    payload: { panes: readonly import("@sma1lboy/rove-plugin-sdk/contract").ModPaneView[] },
  ): void
}

export function startPluginHost(bus: PluginHostBus, opts: PluginHostOptions): PluginHost {
  const host = new PluginHost(opts)
  bus.onPublish((event) => host.handleChannel(event))
  for (const event of bus.snapshot()) host.handleChannel(event)
  host.start()
  return host
}

export function maybeStartPluginHost(
  bus: PluginHostBus,
  options: { readonly homeDir?: string; readonly plugins?: { readonly binPath: string } },
  socketPath: string,
  log: (line: string) => void,
): PluginHost | null {
  if (!options.plugins) return null
  return startPluginHost(bus, {
    homeDir: options.homeDir,
    socketPath,
    binPath: options.plugins.binPath,
    log,
    ...(bus.publish ? { publishMods: (panes) => bus.publish?.("mod.ui", { panes }) } : {}),
  })
}

export class PluginHost {
  private readonly opts: PluginHostOptions
  private readonly reducer = new PluginEventReducer()
  private plugins: LoadedPlugin[] = []
  private enabledIds = new Set<string>()
  private manifestStamps = new Map<string, string>()
  private modStamps = new Map<string, string>()
  private pollTimer: ReturnType<typeof setInterval> | undefined
  private registryStamp = ""
  private reloadTimer: ReturnType<typeof setTimeout> | undefined
  private readonly inFlight: HookKillSet = new Set()
  private stopped = false
  private readonly mods: ModHost | null

  constructor(opts: PluginHostOptions) {
    this.opts = opts
    this.mods = opts.publishMods
      ? new ModHost({
          homeDir: opts.homeDir,
          socketPath: opts.socketPath,
          binPath: opts.binPath,
          publish: opts.publishMods,
          log: opts.log,
        })
      : null
  }

  pressMod(pluginId: string, paneId: string, key: string): ModPressOutcome {
    return this.mods?.press(pluginId, paneId, key) ?? "no-mod"
  }

  submitMod(pluginId: string, paneId: string, key: string, value: string): ModPressOutcome {
    return this.mods?.submit(pluginId, paneId, key, value) ?? "no-mod"
  }

  private syncMods(): void {
    if (!this.mods) return
    const platform = currentPluginPlatform()
    const specs: ModSpec[] = []
    const stamps = new Map<string, string>()
    for (const plugin of this.plugins) {
      const mod = plugin.manifest.mod
      if (mod && supportsPlatform(mod, plugin.manifest, platform)) {
        const stamp = modSourceStamp(plugin.root, mod)
        specs.push({ pluginId: plugin.manifest.id, name: plugin.manifest.name, root: plugin.root, mod, stamp })
        stamps.set(plugin.manifest.id, stamp)
      }
    }
    this.modStamps = stamps
    this.mods.sync(specs)
  }

  start(): void {
    this.watchRegistry()
    this.plugins = this.loadPlugins()
    this.syncMods()
    for (const plugin of this.plugins) {
      for (const [i, hook] of plugin.manifest.startup.entries()) {
        if (!supportsPlatform(hook, plugin.manifest, currentPluginPlatform())) continue
        void this.run(plugin, hook, "startup", { ROVE_PLUGIN_EVENT: "startup" }, `startup[${i}]`)
      }
    }
  }

  async stop(): Promise<void> {
    if (this.stopped) return
    this.stopped = true
    if (this.reloadTimer) clearTimeout(this.reloadTimer)
    if (this.pollTimer) clearInterval(this.pollTimer)
    this.mods?.stop()
    for (const kill of [...this.inFlight]) kill()
    const runs: Promise<void>[] = []
    for (const plugin of this.plugins) {
      for (const [i, hook] of plugin.manifest.shutdown.entries()) {
        if (!supportsPlatform(hook, plugin.manifest, currentPluginPlatform())) continue
        runs.push(this.run(plugin, hook, "shutdown", { ROVE_PLUGIN_EVENT: "shutdown" }, `shutdown[${i}]`))
      }
    }
    await Promise.allSettled(runs)
  }

  handleChannel(event: ChannelEvent): void {
    if (this.stopped) return
    try {
      for (const derived of this.reducer.reduce(event)) this.dispatch(derived)
    } catch (err) {
      this.opts.log?.(`plugin event reduce failed on ${event.channel} — ${String(err)}`)
    }
  }

  handleUiReport(report: {
    readonly kind: PluginEventName
    readonly taskId?: string
    readonly detail?: Record<string, unknown>
  }): void {
    if (this.stopped) return
    try {
      this.dispatch({
        event: report.kind,
        ...(report.taskId ? { taskId: report.taskId, task: this.reducer.contextFor(report.taskId) } : {}),
        ...(report.detail ? { detail: report.detail } : {}),
        at: Date.now(),
      })
    } catch (err) {
      this.opts.log?.(`plugin ui-report dispatch failed for ${report.kind} — ${String(err)}`)
    }
  }

  handleEngineReport(report: {
    readonly kind: string
    readonly taskId: string
    readonly detail?: Record<string, unknown>
    readonly vendor?: string
    readonly tabId?: string
    readonly sessionId?: string
  }): void {
    if (this.stopped) return
    const event = lifecycleEventFor(report.kind, report.detail as { waiting?: string } | undefined)
    if (!event) return
    try {
      this.dispatch({
        event,
        taskId: report.taskId,
        task: this.reducer.contextFor(report.taskId),
        ...(report.vendor ? { vendor: report.vendor } : {}),
        ...(report.tabId ? { tabId: report.tabId } : {}),
        ...(report.sessionId ? { sessionId: report.sessionId } : {}),
        ...(report.detail ? { detail: report.detail } : {}),
        at: Date.now(),
      })
    } catch (err) {
      this.opts.log?.(`plugin engine-report dispatch failed for ${event} — ${String(err)}`)
    }
  }

  private dispatchTo(plugin: LoadedPlugin, event: PluginEvent): void {
    this.mods?.deliver(new Set([plugin.manifest.id]), event)
    const platform = currentPluginPlatform()
    try {
      for (const hook of plugin.manifest.events) {
        if (hook.on !== event.event) continue
        if (!supportsPlatform(hook, plugin.manifest, platform)) continue
        void this.run(
          plugin,
          hook,
          "event",
          { ROVE_PLUGIN_EVENT: event.event, ROVE_PLUGIN_EVENT_JSON: JSON.stringify(event) },
          hook.on,
        )
      }
    } catch (err) {
      this.opts.log?.(`plugin ${plugin.manifest.id}: ${event.event} dispatch failed — ${String(err)}`)
    }
  }

  private dispatch(event: PluginEvent): void {
    this.mods?.deliver(new Set(this.plugins.map((p) => p.manifest.id)), event)
    const platform = currentPluginPlatform()
    for (const plugin of this.plugins) {
      try {
        for (const hook of plugin.manifest.events) {
          if (hook.on !== event.event) continue
          if (!supportsPlatform(hook, plugin.manifest, platform)) continue
          void this.run(
            plugin,
            hook,
            "event",
            {
              ROVE_PLUGIN_EVENT: event.event,
              ROVE_PLUGIN_EVENT_JSON: JSON.stringify(event),
              ...(event.taskId ? { ROVE_PLUGIN_TASK_ID: event.taskId } : {}),
              ...(event.task?.title ? { ROVE_PLUGIN_TASK_TITLE: event.task.title } : {}),
            },
            hook.on,
          )
        }
      } catch (err) {
        this.opts.log?.(`plugin ${plugin.manifest.id}: ${event.event} dispatch failed — ${String(err)}`)
      }
    }
  }

  private loadPlugins(): LoadedPlugin[] {
    const registry = loadPluginRegistry(this.opts.homeDir)
    const platform = currentPluginPlatform()
    const out: LoadedPlugin[] = []
    const enabled = new Set<string>()
    const stamps = new Map<string, string>()
    for (const entry of registry.plugins) {
      if (!entry.enabled) continue
      enabled.add(entry.id)
      stamps.set(entry.root, fileStamp(pluginManifestPath(entry.root)))
      let manifest: PluginManifest
      try {
        manifest = readPluginManifest(entry.root).manifest
      } catch (err) {
        this.opts.log?.(`plugin ${entry.id}: manifest unreadable, skipping — ${String(err)}`)
        continue
      }
      if (!supportsPlatform({}, manifest, platform)) continue
      out.push({ manifest, root: entry.root })
    }
    this.enabledIds = enabled
    this.manifestStamps = stamps
    return out
  }

  private sourcesChanged(): boolean {
    const stamp = fileStamp(pluginRegistryPath(this.opts.homeDir))
    if (stamp !== this.registryStamp) {
      this.registryStamp = stamp
      return true
    }
    for (const [root, was] of this.manifestStamps) {
      if (fileStamp(pluginManifestPath(root)) !== was) return true
    }
    for (const plugin of this.plugins) {
      const was = this.modStamps.get(plugin.manifest.id)
      const mod = plugin.manifest.mod
      if (was !== undefined && mod && modSourceStamp(plugin.root, mod) !== was) return true
    }
    return false
  }

  private watchRegistry(): void {
    this.registryStamp = fileStamp(pluginRegistryPath(this.opts.homeDir))
    this.pollTimer = setInterval(() => {
      if (!this.sourcesChanged()) return
      if (this.reloadTimer) clearTimeout(this.reloadTimer)
      this.reloadTimer = setTimeout(() => {
        if (this.stopped) return
        try {
          const loadedBefore = new Map(this.plugins.map((p) => [p.manifest.id, p]))
          const enabledBefore = this.enabledIds
          this.plugins = this.loadPlugins()
          this.syncMods()
          this.opts.log?.(`plugin registry reloaded (${this.plugins.length} enabled)`)
          const at = Date.now()
          for (const plugin of this.plugins) {
            if (!enabledBefore.has(plugin.manifest.id)) {
              this.dispatchTo(plugin, { event: "plugin.enabled", detail: { pluginId: plugin.manifest.id }, at })
            }
          }
          for (const [id, plugin] of loadedBefore) {
            if (!this.enabledIds.has(id)) {
              this.dispatchTo(plugin, { event: "plugin.disabled", detail: { pluginId: id }, at })
            }
          }
        } catch (err) {
          this.opts.log?.(`plugin registry reload failed — ${String(err)}`)
        }
      }, RELOAD_DEBOUNCE_MS)
    }, REGISTRY_POLL_MS)
    this.pollTimer.unref?.()
  }

  private run(
    plugin: LoadedPlugin,
    spec: PluginCommandSpec,
    kind: HookKind,
    extraEnv: Record<string, string>,
    label: string,
  ): Promise<void> {
    return runPluginHook({
      pluginId: plugin.manifest.id,
      pluginRoot: plugin.root,
      spec,
      kind,
      label,
      extraEnv,
      homeDir: this.opts.homeDir,
      socketPath: this.opts.socketPath,
      binPath: this.opts.binPath,
      log: this.opts.log,
      inFlight: this.inFlight,
    }).catch((err) => {
      this.opts.log?.(`plugin ${plugin.manifest.id} ${label}: ${String(err)}`)
    })
  }
}
