import { readdirSync, statSync } from "node:fs"
import { dirname, extname, join, resolve } from "node:path"
import type { ChannelEvent } from "../daemon/runtime/event-bus.ts"
import { type ModEvent, ModEventReducer, lifecycleEventFor } from "./events.ts"
import { type HookKillSet, type HookKind, runModHook } from "./hook-run.ts"
import {
  type ModCommandSpec,
  type ModEventName,
  type ModManifest,
  currentModPlatform,
  modManifestPath,
  readModManifest,
  supportsPlatform,
} from "./manifest.ts"
import { ModHost, type ModPressOutcome, type ModSpec } from "./mod-host.ts"
import { modRegistryPath } from "./mod-paths.ts"
import { loadModRegistry } from "./registry.ts"

export interface ModRuntimeOptions {
  readonly homeDir?: string
  readonly socketPath: string
  readonly binPath: string
  readonly log?: (line: string) => void
  readonly publishMods?: (panes: readonly import("@sma1lboy/rove-mod-sdk/contract").ModPaneView[]) => void
  readonly spaces?: ModSpaces
}

export interface ModSpaces {
  sync(mods: readonly { readonly root: string; readonly manifest: ModManifest }[]): void
  poll(): void
}

interface LoadedMod {
  readonly manifest: ModManifest
  readonly root: string
}

const RELOAD_DEBOUNCE_MS = 150
const REGISTRY_POLL_MS = 200
const SOURCES_EVERY_POLLS = 5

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

function modSourceStamp(root: string, proc: ModCommandSpec): string {
  return proc.command
    .map((arg) => resolve(root, arg))
    .map((path) => `${fileStamp(path)}[${path.startsWith(root) ? siblingStamps(path) : ""}]`)
    .join("|")
}

interface ModRuntimeBus {
  onPublish(sink: (event: ChannelEvent) => void): () => void
  snapshot(): ChannelEvent[]
  publish?(
    channel: "mod.ui",
    payload: { panes: readonly import("@sma1lboy/rove-mod-sdk/contract").ModPaneView[] },
  ): void
}

export function startModRuntime(bus: ModRuntimeBus, opts: ModRuntimeOptions): ModRuntime {
  const host = new ModRuntime(opts)
  bus.onPublish((event) => host.handleChannel(event))
  for (const event of bus.snapshot()) host.handleChannel(event)
  host.start()
  return host
}

export function maybeStartModRuntime(
  bus: ModRuntimeBus,
  options: { readonly homeDir?: string; readonly mods?: { readonly binPath: string } },
  socketPath: string,
  log: (line: string) => void,
  spaces?: ModSpaces,
): ModRuntime | null {
  if (!options.mods) return null
  return startModRuntime(bus, {
    homeDir: options.homeDir,
    socketPath,
    binPath: options.mods.binPath,
    log,
    ...(spaces ? { spaces } : {}),
    ...(bus.publish ? { publishMods: (panes) => bus.publish?.("mod.ui", { panes }) } : {}),
  })
}

export class ModRuntime {
  private readonly opts: ModRuntimeOptions
  private readonly reducer = new ModEventReducer()
  private mods: LoadedMod[] = []
  private enabledIds = new Set<string>()
  private manifestStamps = new Map<string, string>()
  private modStamps = new Map<string, string>()
  private pollTimer: ReturnType<typeof setInterval> | undefined
  private registryStamp = ""
  private reloadTimer: ReturnType<typeof setTimeout> | undefined
  private readonly inFlight: HookKillSet = new Set()
  private stopped = false
  private readonly host: ModHost | null

  constructor(opts: ModRuntimeOptions) {
    this.opts = opts
    this.host = opts.publishMods
      ? new ModHost({
          homeDir: opts.homeDir,
          socketPath: opts.socketPath,
          binPath: opts.binPath,
          publish: opts.publishMods,
          log: opts.log,
        })
      : null
  }

  pressMod(modId: string, paneId: string, key: string): ModPressOutcome {
    return this.host?.press(modId, paneId, key) ?? "no-mod"
  }

  submitMod(modId: string, paneId: string, key: string, value: string): ModPressOutcome {
    return this.host?.submit(modId, paneId, key, value) ?? "no-mod"
  }

  private syncMods(): void {
    this.opts.spaces?.sync(this.mods)
    if (!this.host) return
    const platform = currentModPlatform()
    const specs: ModSpec[] = []
    const stamps = new Map<string, string>()
    for (const mod of this.mods) {
      const proc = mod.manifest.process
      if (proc && supportsPlatform(proc, mod.manifest, platform)) {
        const stamp = modSourceStamp(mod.root, proc)
        specs.push({ modId: mod.manifest.id, name: mod.manifest.name, root: mod.root, process: proc, stamp })
        stamps.set(mod.manifest.id, stamp)
      }
    }
    this.modStamps = stamps
    this.host.sync(specs)
  }

  start(): void {
    this.watchRegistry()
    this.mods = this.loadMods()
    this.syncMods()
    for (const mod of this.mods) {
      for (const [i, hook] of mod.manifest.startup.entries()) {
        if (!supportsPlatform(hook, mod.manifest, currentModPlatform())) continue
        void this.run(mod, hook, "startup", { ROVE_MOD_EVENT: "startup" }, `startup[${i}]`)
      }
    }
  }

  async stop(): Promise<void> {
    if (this.stopped) return
    this.stopped = true
    if (this.reloadTimer) clearTimeout(this.reloadTimer)
    if (this.pollTimer) clearInterval(this.pollTimer)
    this.host?.stop()
    for (const kill of [...this.inFlight]) kill()
    const runs: Promise<void>[] = []
    for (const mod of this.mods) {
      for (const [i, hook] of mod.manifest.shutdown.entries()) {
        if (!supportsPlatform(hook, mod.manifest, currentModPlatform())) continue
        runs.push(this.run(mod, hook, "shutdown", { ROVE_MOD_EVENT: "shutdown" }, `shutdown[${i}]`))
      }
    }
    await Promise.allSettled(runs)
  }

  handleChannel(event: ChannelEvent): void {
    if (this.stopped) return
    try {
      for (const derived of this.reducer.reduce(event)) this.dispatch(derived)
    } catch (err) {
      this.opts.log?.(`mod event reduce failed on ${event.channel} — ${String(err)}`)
    }
  }

  handleUiReport(report: {
    readonly kind: ModEventName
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
      this.opts.log?.(`mod ui-report dispatch failed for ${report.kind} — ${String(err)}`)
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
      this.opts.log?.(`mod engine-report dispatch failed for ${event} — ${String(err)}`)
    }
  }

  private dispatchTo(mod: LoadedMod, event: ModEvent): void {
    this.host?.deliver(new Set([mod.manifest.id]), event)
    const platform = currentModPlatform()
    try {
      for (const hook of mod.manifest.events) {
        if (hook.on !== event.event) continue
        if (!supportsPlatform(hook, mod.manifest, platform)) continue
        void this.run(
          mod,
          hook,
          "event",
          { ROVE_MOD_EVENT: event.event, ROVE_MOD_EVENT_JSON: JSON.stringify(event) },
          hook.on,
        )
      }
    } catch (err) {
      this.opts.log?.(`mod ${mod.manifest.id}: ${event.event} dispatch failed — ${String(err)}`)
    }
  }

  private dispatch(event: ModEvent): void {
    this.host?.deliver(new Set(this.mods.map((p) => p.manifest.id)), event)
    const platform = currentModPlatform()
    for (const mod of this.mods) {
      try {
        for (const hook of mod.manifest.events) {
          if (hook.on !== event.event) continue
          if (!supportsPlatform(hook, mod.manifest, platform)) continue
          void this.run(
            mod,
            hook,
            "event",
            {
              ROVE_MOD_EVENT: event.event,
              ROVE_MOD_EVENT_JSON: JSON.stringify(event),
              ...(event.taskId ? { ROVE_MOD_TASK_ID: event.taskId } : {}),
              ...(event.task?.title ? { ROVE_MOD_TASK_TITLE: event.task.title } : {}),
            },
            hook.on,
          )
        }
      } catch (err) {
        this.opts.log?.(`mod ${mod.manifest.id}: ${event.event} dispatch failed — ${String(err)}`)
      }
    }
  }

  private loadMods(): LoadedMod[] {
    const registry = loadModRegistry(this.opts.homeDir)
    const platform = currentModPlatform()
    const out: LoadedMod[] = []
    const enabled = new Set<string>()
    const stamps = new Map<string, string>()
    for (const entry of registry.mods) {
      if (!entry.enabled) continue
      enabled.add(entry.id)
      stamps.set(entry.root, fileStamp(modManifestPath(entry.root)))
      let manifest: ModManifest
      try {
        manifest = readModManifest(entry.root).manifest
      } catch (err) {
        this.opts.log?.(`mod ${entry.id}: manifest unreadable, skipping — ${String(err)}`)
        continue
      }
      if (!supportsPlatform({}, manifest, platform)) continue
      out.push({ manifest, root: entry.root })
    }
    this.enabledIds = enabled
    this.manifestStamps = stamps
    return out
  }

  private registryChanged(): boolean {
    const stamp = fileStamp(modRegistryPath(this.opts.homeDir))
    if (stamp === this.registryStamp) return false
    this.registryStamp = stamp
    return true
  }

  private sourcesChanged(): boolean {
    for (const [root, was] of this.manifestStamps) {
      if (fileStamp(modManifestPath(root)) !== was) return true
    }
    for (const mod of this.mods) {
      const was = this.modStamps.get(mod.manifest.id)
      const proc = mod.manifest.process
      if (was !== undefined && proc && modSourceStamp(mod.root, proc) !== was) return true
    }
    return false
  }

  private watchRegistry(): void {
    this.registryStamp = fileStamp(modRegistryPath(this.opts.homeDir))
    let polls = 0
    this.pollTimer = setInterval(() => {
      this.opts.spaces?.poll()
      polls++
      if (!this.registryChanged() && !(polls % SOURCES_EVERY_POLLS === 0 && this.sourcesChanged())) return
      if (this.reloadTimer) clearTimeout(this.reloadTimer)
      this.reloadTimer = setTimeout(() => {
        if (this.stopped) return
        try {
          const loadedBefore = new Map(this.mods.map((p) => [p.manifest.id, p]))
          const enabledBefore = this.enabledIds
          this.mods = this.loadMods()
          this.syncMods()
          this.opts.log?.(`mod registry reloaded (${this.mods.length} enabled)`)
          const at = Date.now()
          for (const mod of this.mods) {
            if (!enabledBefore.has(mod.manifest.id)) {
              this.dispatchTo(mod, { event: "mod.enabled", detail: { modId: mod.manifest.id }, at })
            }
          }
          for (const [id, mod] of loadedBefore) {
            if (!this.enabledIds.has(id)) {
              this.dispatchTo(mod, { event: "mod.disabled", detail: { modId: id }, at })
            }
          }
        } catch (err) {
          this.opts.log?.(`mod registry reload failed — ${String(err)}`)
        }
      }, RELOAD_DEBOUNCE_MS)
    }, REGISTRY_POLL_MS)
    this.pollTimer.unref?.()
  }

  private run(
    mod: LoadedMod,
    spec: ModCommandSpec,
    kind: HookKind,
    extraEnv: Record<string, string>,
    label: string,
  ): Promise<void> {
    return runModHook({
      modId: mod.manifest.id,
      modRoot: mod.root,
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
      this.opts.log?.(`mod ${mod.manifest.id} ${label}: ${String(err)}`)
    })
  }
}
