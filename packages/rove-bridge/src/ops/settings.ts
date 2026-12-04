import { execFile } from "node:child_process"
import { existsSync, rmSync } from "node:fs"
import { isAbsolute } from "node:path"
import { type MarketplaceResult, fetchMarketplace } from "@sma1lboy/rove-client/lib/plugin-market.ts"
import { type PluginRowView, readPluginRows, setPluginEnabled } from "@sma1lboy/rove-client/lib/plugins-core.ts"
import { engineDisplayName } from "@sma1lboy/rove-core/engine/interactive-command.ts"
import { FEEDBACK_KINDS, isFeedbackKind } from "@sma1lboy/rove-core/lib/feedback.ts"
import { updatePluginRegistry } from "@sma1lboy/rove-core/state/plugin-registry.ts"
import { CURRENT_VERSION } from "@sma1lboy/rove-core/version.ts"
import { isDaemonVersionStale } from "@sma1lboy/rove-daemon/daemon/protocol"
import {
  BUILTIN_MODS,
  type BuiltinModId,
  installedBuiltinMods,
  isBuiltinModId,
  setBuiltinModInstalled,
} from "@sma1lboy/rove-daemon/plugins/builtin-mods"
import { pluginCheckoutDir } from "@sma1lboy/rove-daemon/plugins/plugin-paths"
import { loadPluginRegistry, removePluginEntry } from "@sma1lboy/rove-daemon/plugins/registry"
import { BridgeError } from "../protocol.ts"
import { type UsageStore, usageStore } from "../usage-store.ts"
import { bool, flag, optText, tabId, taskId, text } from "./args.ts"
import type { OpTable } from "./types.ts"

const PLUGIN_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/
const PLUGIN_SPEC = /^[A-Za-z0-9][\w.-]*\/[\w.-]+(\/[\w.-]+)*$/

const INSTALL_TIMEOUT_MS = 180_000

function roveCli(): string[] {
  const entry = process.argv[1]
  return entry && isAbsolute(entry) && existsSync(entry) ? [process.execPath, entry] : [process.execPath]
}

function installPlugin(spec: string): Promise<void> {
  const [bin, ...head] = roveCli()
  return new Promise((resolve, reject) => {
    execFile(
      bin as string,
      [...head, "plugin", "install", spec, "--yes"],
      { timeout: INSTALL_TIMEOUT_MS },
      (err, stdout, stderr) => {
        if (!err) return resolve()
        const reason = (stderr || stdout || err.message).trim().split("\n").pop() ?? "install failed"
        reject(new BridgeError("PLUGIN_FAILED", reason))
      },
    )
  })
}

function removePlugin(id: string): { linked: boolean } {
  const entry = loadPluginRegistry().plugins.find((p) => p.id === id)
  if (!entry) throw new BridgeError("BAD_ARGS", `${id} is not an installed plugin`)
  updatePluginRegistry((registry) => removePluginEntry(registry, id))
  const linked = entry.source.kind === "link"
  if (!linked) rmSync(pluginCheckoutDir(id), { recursive: true, force: true })
  return { linked }
}

export interface SettingsDeps {
  readonly usage: UsageStore
  readonly bridgeVersion: string
  readonly engineName: (id: string) => string
  readonly listPlugins: () => readonly PluginRowView[]
  readonly pluginIds: () => readonly string[]
  readonly setPluginEnabled: (id: string, enabled: boolean) => void
  readonly installPlugin: (spec: string) => Promise<void>
  readonly market: (query?: string) => Promise<MarketplaceResult>
  readonly removePlugin: (id: string) => { linked: boolean }
  readonly installedMods: () => readonly BuiltinModId[]
  readonly setModInstalled: (id: BuiltinModId, installed: boolean) => void
}

const realDeps: SettingsDeps = {
  usage: usageStore,
  bridgeVersion: CURRENT_VERSION,
  engineName: engineDisplayName,
  listPlugins: () => readPluginRows(),
  pluginIds: () => loadPluginRegistry().plugins.map((p) => p.id),
  setPluginEnabled: (id, enabled) => setPluginEnabled(id, enabled),
  installPlugin,
  market: fetchMarketplace,
  removePlugin,
  installedMods: () => installedBuiltinMods(),
  setModInstalled: (id, installed) => setBuiltinModInstalled(id, installed),
}

interface DaemonStatus {
  readonly roveVersion?: string
  readonly uptimeMs?: number
  readonly startedAt?: string
  readonly attachedClients?: number
  readonly automationHold?: boolean
  readonly taskCount?: number
}

export function createSettingsOps(deps: SettingsDeps): OpTable {
  return {
    "usage.get": {
      kind: "read",
      destructive: false,
      wraps:
        "the orchestrator's usageSnapshotSignal (daemon usage.snapshot) and, given taskId+tabId, its contextUsageSignal for that session; both held by the bridge",
      async run(args) {
        const rows = deps.usage.get()
        const usage = rows === null ? null : rows.map((row) => ({ ...row, name: deps.engineName(row.vendor) }))
        if (args.taskId === undefined) return { usage }
        return { usage, context: deps.usage.context(`${taskId(args)}::${tabId(args)}`) }
      },
    },
    "daemon.info": {
      kind: "read",
      destructive: false,
      wraps: "daemon RPC daemon.status, compared with the bridge's own Rove build (isDaemonVersionStale)",
      async run(_args, { api }) {
        const status = await api.rpc<DaemonStatus>("daemon.status", {})
        return {
          daemonVersion: status.roveVersion ?? null,
          bridgeVersion: deps.bridgeVersion,
          stale: isDaemonVersionStale(status.roveVersion, deps.bridgeVersion),
          ...(status.uptimeMs !== undefined ? { uptimeMs: status.uptimeMs } : {}),
          ...(status.startedAt !== undefined ? { startedAt: status.startedAt } : {}),
          ...(status.taskCount !== undefined ? { taskCount: status.taskCount } : {}),
          ...(status.attachedClients !== undefined ? { attachedClients: status.attachedClients } : {}),
          ...(status.automationHold !== undefined ? { automationHold: status.automationHold } : {}),
        }
      },
    },
    "plugins.list": {
      kind: "read",
      destructive: false,
      wraps: "settings Plugins section's readPluginRows (registry + manifest + last run)",
      async run() {
        return {
          plugins: deps.listPlugins().map((p) => ({
            id: p.id,
            name: p.name,
            description: p.description,
            icon: p.icon,
            version: p.version,
            enabled: p.enabled,
            linked: p.linked,
            platformOk: p.platformOk,
            hooksDeclared: p.hooksDeclared,
            updateAvailable: p.updateAvailable,
            declares: p.declares,
            lastRun: p.lastRun
              ? { at: p.lastRun.at, label: p.lastRun.label, ok: p.lastRun.ok, running: p.lastRun.running }
              : null,
          })),
        }
      },
    },
    "plugin.setEnabled": {
      kind: "write",
      destructive: true,
      wraps: "settings Plugins section's setPluginEnabled (plugins.json; the daemon file-watches it)",
      async run(args) {
        const id = text(args, "id", 64)
        if (!PLUGIN_ID.test(id) || !deps.pluginIds().includes(id)) {
          throw new BridgeError("BAD_ARGS", `${id} is not an installed plugin`)
        }
        const enabled = bool(args, "enabled")
        deps.setPluginEnabled(id, enabled)
        return { id, enabled }
      },
    },
    "plugins.market": {
      kind: "read",
      destructive: false,
      wraps: "`rove plugin search`: Rove's own mods plus GitHub repositories tagged rove-plugin",
      async run(args) {
        const query = typeof args.query === "string" ? args.query.trim().slice(0, 80) : ""
        const { entries, offline } = await deps.market(query || undefined)
        const installed = new Set(
          deps
            .listPlugins()
            .filter((p) => !p.linked)
            .map((p) => p.source.toLowerCase()),
        )
        return {
          offline,
          entries: entries.map((e) => ({
            ref: e.ref,
            desc: e.desc,
            stars: e.stars ?? null,
            firstParty: e.firstParty === true,
            installed: installed.has(e.ref.toLowerCase()),
          })),
        }
      },
    },
    "plugin.install": {
      kind: "write",
      destructive: true,
      wraps: "`rove plugin install <owner/repo[/subdir]> --yes`: clones, runs the build commands, registers",
      async run(args) {
        const spec = text(args, "spec", 200)
        if (!PLUGIN_SPEC.test(spec)) throw new BridgeError("BAD_ARGS", `${spec} is not an owner/repo spec`)
        await deps.installPlugin(spec)
        return { spec }
      },
    },
    "plugin.remove": {
      kind: "write",
      destructive: true,
      wraps: "`rove plugin unlink` for a linked plugin (files stay), `rove plugin uninstall` for an installed one",
      async run(args) {
        const id = text(args, "id", 64)
        if (!PLUGIN_ID.test(id) || !deps.pluginIds().includes(id)) {
          throw new BridgeError("BAD_ARGS", `${id} is not an installed plugin`)
        }
        return { id, ...deps.removePlugin(id) }
      },
    },
    "builtinMods.list": {
      kind: "read",
      destructive: false,
      wraps: "builtin-mods.json: the first-party mods (Kanban, Issues) and which are installed",
      async run() {
        const installed = new Set(deps.installedMods())
        return {
          mods: BUILTIN_MODS.map((mod) => ({
            id: mod.id,
            name: mod.name,
            description: mod.description,
            installed: installed.has(mod.id),
          })),
        }
      },
    },
    "builtinMod.setInstalled": {
      kind: "write",
      destructive: false,
      wraps: "builtin-mods.json (the TUI, the daemon and `rove api` read the same file)",
      async run(args) {
        const id = text(args, "id", 64)
        if (!isBuiltinModId(id)) throw new BridgeError("BAD_ARGS", `${id} is not a first-party mod`)
        const installed = bool(args, "installed")
        deps.setModInstalled(id, installed)
        return { id, installed }
      },
    },
    "feedback.send": {
      kind: "write",
      destructive: true,
      wraps: "rove api feedback (GitHub issue on the Rove repo via gh; a prefilled new-issue link when gh cannot file)",
      run(args, { api }) {
        const argv = [flag("title", text(args, "title", 200).trim()), flag("body", text(args, "body", 10_000))]
        const kind = optText(args, "kind", 16)
        if (kind !== undefined) {
          if (!isFeedbackKind(kind))
            throw new BridgeError("BAD_ARGS", `kind must be one of ${FEEDBACK_KINDS.join(", ")}`)
          argv.push(flag("kind", kind))
        }
        return api.verb("feedback", argv)
      },
    },
  }
}

export const settingsOps: OpTable = createSettingsOps(realDeps)
