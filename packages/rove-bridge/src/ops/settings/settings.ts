import { execFile } from "node:child_process"
import { existsSync, rmSync } from "node:fs"
import { isAbsolute } from "node:path"
import { type MarketplaceResult, fetchMarketplace } from "@sma1lboy/rove-client/lib/mod-market.ts"
import { type ModRowView, readModRows, setModEnabled } from "@sma1lboy/rove-client/lib/mods-core.ts"
import { engineDisplayName } from "@sma1lboy/rove-core/engine/session/interactive-command.ts"
import { FEEDBACK_KINDS, isFeedbackKind } from "@sma1lboy/rove-core/lib/node/feedback.ts"
import { updateModRegistry } from "@sma1lboy/rove-core/state/integrations/mod-registry.ts"
import { CURRENT_VERSION } from "@sma1lboy/rove-core/version.ts"
import { isClientBehind } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import {
  BUILTIN_MODS,
  type BuiltinModId,
  installedBuiltinMods,
  isBuiltinModId,
  setBuiltinModInstalled,
} from "@sma1lboy/rove-daemon/mods/builtin-mods.ts"
import { modCheckoutDir } from "@sma1lboy/rove-daemon/mods/mod-paths.ts"
import { loadModRegistry, removeModEntry } from "@sma1lboy/rove-daemon/mods/registry.ts"
import { daemonNote } from "../../feeds/status/daemon-note.ts"
import { type UsageStore, usageStore } from "../../feeds/usage-store.ts"
import { BridgeError } from "../../transport/protocol.ts"
import { bool, flag, optText, tabId, taskId, text } from "../args.ts"
import type { Args, BridgeApi, OpTable } from "../types.ts"

const MOD_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/
const MOD_SPEC = /^[A-Za-z0-9][\w.-]*\/[\w.-]+(\/[\w.-]+)*$/

const INSTALL_TIMEOUT_MS = 180_000

function roveCli(): string[] {
  const entry = process.argv[1]
  return entry && isAbsolute(entry) && existsSync(entry) ? [process.execPath, entry] : [process.execPath]
}

const SAID = /^\S+ mod: /

export function installFailure(output: string): string {
  const lines = output.trim().split("\n")
  return (lines.findLast((line) => SAID.test(line)) ?? lines.at(-1) ?? "").replace(SAID, "").trim() || "install failed"
}

function installMod(spec: string): Promise<void> {
  const [bin, ...head] = roveCli()
  return new Promise((resolve, reject) => {
    execFile(
      bin as string,
      [...head, "mod", "install", spec, "--yes"],
      { timeout: INSTALL_TIMEOUT_MS },
      (err, stdout, stderr) => {
        if (!err) return resolve()
        reject(new BridgeError("MOD_FAILED", installFailure(stderr || stdout || err.message)))
      },
    )
  })
}

function removeMod(id: string): { linked: boolean } {
  const entry = loadModRegistry().mods.find((p) => p.id === id)
  if (!entry) throw new BridgeError("BAD_ARGS", `${id} is not an installed mod`)
  updateModRegistry((registry) => removeModEntry(registry, id))
  const linked = entry.source.kind === "link"
  if (!linked) rmSync(modCheckoutDir(id), { recursive: true, force: true })
  return { linked }
}

export interface SettingsDeps {
  readonly usage: UsageStore
  readonly bridgeVersion: string
  readonly engineName: (id: string) => string
  readonly listMods: () => readonly ModRowView[]
  readonly modIds: () => readonly string[]
  readonly setModEnabled: (id: string, enabled: boolean) => void
  readonly installMod: (spec: string) => Promise<void>
  readonly market: (query?: string) => Promise<MarketplaceResult>
  readonly removeMod: (id: string) => { linked: boolean }
  readonly installedMods: () => readonly BuiltinModId[]
  readonly setModInstalled: (id: BuiltinModId, installed: boolean) => void
}

const realDeps: SettingsDeps = {
  usage: usageStore,
  bridgeVersion: CURRENT_VERSION,
  engineName: engineDisplayName,
  listMods: () => readModRows(),
  modIds: () => loadModRegistry().mods.map((p) => p.id),
  setModEnabled: (id, enabled) => setModEnabled(id, enabled),
  installMod,
  market: fetchMarketplace,
  removeMod,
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

async function runDaemonInfo(deps: SettingsDeps, api: BridgeApi) {
  const status = await api.rpc<DaemonStatus>("daemon.status", {})
  return {
    daemonVersion: status.roveVersion ?? null,
    bridgeVersion: deps.bridgeVersion,
    stale: isClientBehind(status.roveVersion, deps.bridgeVersion),
    ...(daemonNote.get() ? { note: daemonNote.get() } : {}),
    ...(status.uptimeMs !== undefined ? { uptimeMs: status.uptimeMs } : {}),
    ...(status.startedAt !== undefined ? { startedAt: status.startedAt } : {}),
    ...(status.taskCount !== undefined ? { taskCount: status.taskCount } : {}),
    ...(status.attachedClients !== undefined ? { attachedClients: status.attachedClients } : {}),
    ...(status.automationHold !== undefined ? { automationHold: status.automationHold } : {}),
  }
}

function listPlugins(deps: SettingsDeps) {
  return {
    plugins: deps.listMods().map((p) => ({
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
}

async function runPluginsMarket(deps: SettingsDeps, args: Args) {
  const query = typeof args.query === "string" ? args.query.trim().slice(0, 80) : ""
  const { entries, offline } = await deps.market(query || undefined)
  const installed = new Set(
    deps
      .listMods()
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
}

function runFeedbackSend(args: Args, api: BridgeApi) {
  const argv = [flag("title", text(args, "title", 200).trim()), flag("body", text(args, "body", 10_000))]
  const kind = optText(args, "kind", 16)
  if (kind !== undefined) {
    if (!isFeedbackKind(kind)) throw new BridgeError("BAD_ARGS", `kind must be one of ${FEEDBACK_KINDS.join(", ")}`)
    argv.push(flag("kind", kind))
  }
  return api.verb("feedback", argv)
}

function runPluginSetEnabled(deps: SettingsDeps, args: Args) {
  const id = text(args, "id", 64)
  if (!MOD_ID.test(id) || !deps.modIds().includes(id)) {
    throw new BridgeError("BAD_ARGS", `${id} is not an installed mod`)
  }
  const enabled = bool(args, "enabled")
  deps.setModEnabled(id, enabled)
  return { id, enabled }
}

function runPluginRemove(deps: SettingsDeps, args: Args) {
  const id = text(args, "id", 64)
  if (!MOD_ID.test(id) || !deps.modIds().includes(id)) {
    throw new BridgeError("BAD_ARGS", `${id} is not an installed mod`)
  }
  return { id, ...deps.removeMod(id) }
}

export function listBuiltinMods(deps: Pick<SettingsDeps, "installedMods"> = realDeps) {
  const installed = new Set(deps.installedMods())
  return {
    mods: BUILTIN_MODS.map((mod) => ({
      id: mod.id,
      name: mod.name,
      description: mod.description,
      installed: installed.has(mod.id),
    })),
  }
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
      wraps:
        "daemon RPC daemon.status, compared with the bridge's own Rove build (isClientBehind); `note` says what a take-over at start came to",
      run: (_args, { api }) => runDaemonInfo(deps, api),
    },
    "plugins.list": {
      kind: "read",
      destructive: false,
      wraps: "settings Mods section's readModRows (registry + manifest + last run)",
      async run() {
        return listPlugins(deps)
      },
    },
    "plugin.setEnabled": {
      kind: "write",
      destructive: true,
      wraps: "settings Mods section's setModEnabled (mods.json; the daemon file-watches it)",
      async run(args) {
        return runPluginSetEnabled(deps, args)
      },
    },
    "plugins.market": {
      kind: "read",
      destructive: false,
      wraps: "`rove mod search`: Rove's own mods plus GitHub repositories tagged rove-mod",
      run: (args) => runPluginsMarket(deps, args),
    },
    "plugin.install": {
      kind: "write",
      destructive: true,
      wraps: "`rove mod install <owner/repo[/subdir]> --yes`: clones, runs the build commands, registers",
      async run(args) {
        const spec = text(args, "spec", 200)
        if (!MOD_SPEC.test(spec)) throw new BridgeError("BAD_ARGS", `${spec} is not an owner/repo spec`)
        await deps.installMod(spec)
        return { spec }
      },
    },
    "plugin.remove": {
      kind: "write",
      destructive: true,
      wraps: "`rove mod unlink` for a linked mod (files stay), `rove mod uninstall` for an installed one",
      async run(args) {
        return runPluginRemove(deps, args)
      },
    },
    "builtinMods.list": {
      kind: "read",
      destructive: false,
      wraps: "builtin-mods.json: the first-party mods (Kanban, Issues) and which are installed",
      async run() {
        return listBuiltinMods(deps)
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
      run: (args, { api }) => runFeedbackSend(args, api),
    },
  }
}

export const settingsOps: OpTable = createSettingsOps(realDeps)
