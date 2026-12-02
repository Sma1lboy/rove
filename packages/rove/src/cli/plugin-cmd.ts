import { failureHint } from "../lib/failure-hint"

import { spawnSync } from "node:child_process"
import { readFileSync, rmSync } from "node:fs"
import { SUBCOMMAND_VERBS } from "@sma1lboy/rove-api/cli/subcommands.ts"
import { flagValue } from "@sma1lboy/rove-core/lib/argv.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/error-message.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"
import { updatePluginRegistry } from "@sma1lboy/rove-core/state/plugin-registry.ts"
import { defaultDaemonSocketPath } from "@sma1lboy/rove-daemon/daemon/paths"
import { isBuiltinModId } from "@sma1lboy/rove-daemon/plugins/builtin-mods"
import { buildPluginEnv } from "@sma1lboy/rove-daemon/plugins/env"
import {
  type PluginManifest,
  type PluginPlatform,
  currentPluginPlatform,
  qualifiedActionId,
  readPluginManifest,
  supportsPlatform,
} from "@sma1lboy/rove-daemon/plugins/manifest"
import { buildPaneArgv } from "@sma1lboy/rove-daemon/plugins/pane-command"
import { pluginCheckoutDir, pluginConfigDir, pluginLogPath } from "@sma1lboy/rove-daemon/plugins/plugin-paths"
import { type PluginRegistryEntry, loadPluginRegistry, removePluginEntry } from "@sma1lboy/rove-daemon/plugins/registry"
import { resolvePluginBinPath } from "./plugin-bin-path.ts"
import { builtinModRows, setBuiltinMod } from "./plugin-builtin.ts"
import { PluginCliError, installPlugin, linkPlugin } from "./plugin-install.ts"

const CLI_NAME = ROVE_PRODUCT_NAME

function printUsage(out: NodeJS.WriteStream): void {
  out.write(
    [
      `usage: ${CLI_NAME} plugin <command>`,
      "",
      "  install <owner/repo[/subdir]> [--yes] [--ref <rev>]   clone from GitHub, preview, build, register",
      "  install kanban | issues                               install a first-party mod (uninstall keeps its data)",
      "  link <dir>                                            register a local plugin directory (dev)",
      "  list                                                  first-party mods, installed + linked plugins",
      "  search [query]                                        browse the marketplace (GitHub topic rove-plugin)",
      "  outdated                                              check GitHub-installed plugins against upstream",
      "  update <id…> | --all [--yes]                          reinstall stale plugins from GitHub",
      "  enable <id> | disable <id>                            toggle a plugin without unregistering it",
      "  unlink <id>                                           unregister a linked plugin (files untouched)",
      "  uninstall <id-or-spec>                                unregister + remove the managed checkout",
      "  config-dir <id>                                       print the plugin's config directory",
      "  log <id> [-n <count>]                                 tail the plugin's command-run log",
      "  action list [--plugin <id>]                           declared actions",
      "  action invoke <plugin-id.action-id>                   run an action now",
      "  pane open <plugin-id.pane-id> [--task <task-id>]      open a plugin pane as a terminal tab (JSON:",
      "                                                        clients — 0 = no attached UI performed the split)",
      "",
      "Marketplace: https://github.com/topics/rove-plugin",
      "",
    ].join("\n"),
  )
}

interface LoadedEntry {
  readonly entry: PluginRegistryEntry
  readonly manifest: PluginManifest | undefined
}

function loadAll(): LoadedEntry[] {
  return loadPluginRegistry().plugins.map((entry) => {
    try {
      return { entry, manifest: readPluginManifest(entry.root).manifest }
    } catch {
      return { entry, manifest: undefined }
    }
  })
}

function requireEntry(id: string): PluginRegistryEntry {
  const entry = loadPluginRegistry().plugins.find((p) => p.id === id)
  if (!entry) throw new PluginCliError(`no plugin registered as \`${id}\`; see \`${CLI_NAME} plugin list\``)
  return entry
}

function listPlugins(): void {
  for (const row of builtinModRows()) console.log(row)
  const all = loadAll()
  if (all.length === 0) {
    console.log(
      `no other plugins installed. Try: ${CLI_NAME} plugin install <owner/repo> — browse the \`rove-plugin\` GitHub topic.`,
    )
    return
  }
  for (const { entry, manifest } of all) {
    const state = entry.enabled ? "enabled" : "disabled"
    const kind = entry.source.kind === "link" ? `linked ${entry.root}` : entry.source.spec
    const broken = manifest ? "" : "  [manifest unreadable]"
    console.log(`${entry.id}  v${entry.version}  ${state}  (${kind})${broken}`)
  }
}

function setEnabled(id: string, enabled: boolean): void {
  requireEntry(id)
  updatePluginRegistry((registry) => ({
    plugins: registry.plugins.map((p) => (p.id === id ? { ...p, enabled } : p)),
  }))
  console.log(`${enabled ? "enabled" : "disabled"} ${id}`)
}

function unlink(id: string): void {
  const entry = requireEntry(id)
  if (entry.source.kind !== "link") throw new PluginCliError(`\`${id}\` is a GitHub install; use uninstall`)
  updatePluginRegistry((registry) => removePluginEntry(registry, id))
  console.log(`unlinked ${id} (files untouched at ${entry.root})`)
}

function uninstall(idOrSpec: string): void {
  const registry = loadPluginRegistry()
  const entry = registry.plugins.find(
    (p) => p.id === idOrSpec || (p.source.kind === "github" && p.source.spec === idOrSpec),
  )
  if (!entry) throw new PluginCliError(`no plugin registered as \`${idOrSpec}\``)
  if (entry.source.kind === "link") throw new PluginCliError(`\`${entry.id}\` is linked; use unlink`)
  updatePluginRegistry((fresh) => removePluginEntry(fresh, entry.id))
  rmSync(pluginCheckoutDir(entry.id), { recursive: true, force: true })
  console.log(`uninstalled ${entry.id} (config/state kept under ~/.rove/plugins/${entry.id}/)`)
}

function listActions(pluginFilter?: string): void {
  for (const { entry, manifest } of loadAll()) {
    if (!manifest || (pluginFilter && entry.id !== pluginFilter)) continue
    for (const action of manifest.actions) {
      console.log(`${qualifiedActionId(entry.id, action.id)}  ${action.title}`)
    }
  }
}

function findByLongestPluginPrefix<T>(
  qualified: string,
  options: { enabledOnly?: boolean },
  findItem: (manifest: PluginManifest, suffix: string) => T | undefined,
): { entry: PluginRegistryEntry; manifest: PluginManifest; item: T } | undefined {
  type LoadedWithManifest = { readonly entry: PluginRegistryEntry; readonly manifest: PluginManifest }
  for (const { entry, manifest } of (loadAll() as LoadedWithManifest[])
    .filter(({ entry, manifest }) =>
      Boolean(manifest && (!options.enabledOnly || entry.enabled) && qualified.startsWith(`${entry.id}.`)),
    )
    .sort((a, b) => b.entry.id.length - a.entry.id.length)) {
    const item = findItem(manifest, qualified.slice(entry.id.length + 1))
    if (item !== undefined) return { entry, manifest, item }
  }
  return undefined
}

function assertPlatformSupported(
  label: string,
  item: { readonly platforms?: readonly PluginPlatform[] },
  manifest: PluginManifest,
): void {
  if (supportsPlatform(item, manifest, currentPluginPlatform())) return
  const declared = (item.platforms ?? manifest.platforms ?? []).join(", ")
  throw new PluginCliError(`\`${label}\` is not supported on this platform (declares ${declared})`)
}

function invokeAction(qualified: string, extraArgs: string[]): void {
  const hit = findByLongestPluginPrefix(qualified, { enabledOnly: true }, (manifest, actionId) =>
    manifest.actions.find((a) => a.id === actionId),
  )
  if (!hit) throw new PluginCliError(`no action \`${qualified}\`; see \`${CLI_NAME} plugin action list\``)
  assertPlatformSupported(qualified, hit.item, hit.manifest)

  const action = hit.item
  const [cmd, ...args] = [...action.command, ...extraArgs]
  const res = spawnSync(cmd as string, args, {
    cwd: hit.entry.root,
    stdio: "inherit",
    env: buildPluginEnv({
      socketPath: defaultDaemonSocketPath(),
      binPath: resolvePluginBinPath(),
      pluginId: hit.entry.id,
      pluginRoot: hit.entry.root,
      extra: { ROVE_PLUGIN_ACTION_ID: action.id, ROVE_PLUGIN_INVOKE_CWD: process.cwd() },
    }),
  })
  process.exit(res.status ?? 1)
}

function resolvePaneQualified(qualified: string): { pluginId: string; entrypoint: string } {
  const hit = findByLongestPluginPrefix(qualified, { enabledOnly: false }, (manifest, entrypoint) =>
    manifest.panes.find((p) => p.id === entrypoint),
  )
  if (!hit) throw new PluginCliError(`no pane \`${qualified}\`; see \`${CLI_NAME} plugin list\``)
  return { pluginId: hit.entry.id, entrypoint: hit.item.id }
}

async function openPane(pluginId: string, entrypoint: string, taskFlag: string | undefined): Promise<void> {
  const loaded = loadAll().find(({ entry }) => entry.id === pluginId)
  if (!loaded?.manifest) throw new PluginCliError(`no plugin \`${pluginId}\` (or its manifest is unreadable)`)
  if (!loaded.entry.enabled) throw new PluginCliError(`\`${pluginId}\` is disabled`)
  const pane = loaded.manifest.panes.find((p) => p.id === entrypoint)
  if (!pane) throw new PluginCliError(`no pane \`${entrypoint}\` in \`${pluginId}\`; declare it under [[panes]]`)
  assertPlatformSupported(`${pluginId}.${pane.id}`, pane, loaded.manifest)

  const { openDaemonSession, resolveActiveTaskId } = await import("@sma1lboy/rove-core/client/daemon-session.ts")
  const session = await openDaemonSession({ mode: "start" })
  try {
    const taskId = taskFlag ?? (await resolveActiveTaskId(session.client))
    if (!taskId) throw new PluginCliError("no active task; pass --task <id>")
    const argv = buildPaneArgv(loaded.entry.id, loaded.entry.root, pane, {
      socketPath: defaultDaemonSocketPath(),
      binPath: resolvePluginBinPath(),
      taskId,
    })
    const reply = (await session.client.request("tab.open", {
      taskId,
      argv,
      title: pane.title,
      placement: pane.placement,
    })) as Record<string, unknown> | undefined
    console.log(JSON.stringify({ ...reply, ok: true, pane: `${pluginId}.${pane.id}`, taskId, title: pane.title }))
  } finally {
    session.close()
  }
}

function tailLog(id: string, count: number): void {
  requireEntry(id)
  let text: string
  try {
    text = readFileSync(pluginLogPath(id), "utf8")
  } catch {
    console.log("(no runs logged yet)")
    return
  }
  const lines = text.trimEnd().split("\n")
  for (const line of lines.slice(-count)) console.log(line)
}

class PluginUsageError extends Error {}

function parseInstallArgs(args: readonly string[]): { spec: string; yes: boolean; ref?: string } {
  let spec: string | undefined
  let yes = false
  let ref: string | undefined
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === "--yes" || a === "-y") {
      yes = true
    } else if (a === "--ref") {
      const next = args[++i]
      if (next === undefined) throw new PluginUsageError("--ref requires a value")
      ref = next
    } else if (a.startsWith("--ref=")) {
      ref = a.slice("--ref=".length)
      if (!ref) throw new PluginUsageError("--ref requires a value")
    } else if (a.startsWith("-")) {
      throw new PluginUsageError(`unknown flag "${a}"`)
    } else if (spec === undefined) {
      spec = a
    } else {
      throw new PluginUsageError(`unexpected argument "${a}"`)
    }
  }
  if (!spec) throw new PluginUsageError("install needs <owner/repo[/subdir]>")
  return { spec, yes, ref }
}

function parseLogArgs(args: readonly string[]): { id: string; count: number } {
  let id: string | undefined
  let count = 20
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === "-n" || a === "--lines") {
      const raw = args[++i]
      if (raw === undefined || !/^\d+$/.test(raw) || Number.parseInt(raw, 10) <= 0) {
        throw new PluginUsageError(`${a} requires a positive integer`)
      }
      count = Number.parseInt(raw, 10)
    } else if (a.startsWith("--lines=") || a.startsWith("-n=")) {
      const raw = a.slice(a.indexOf("=") + 1)
      if (!/^\d+$/.test(raw) || Number.parseInt(raw, 10) <= 0) {
        throw new PluginUsageError(`${a.slice(0, a.indexOf("="))} requires a positive integer`)
      }
      count = Number.parseInt(raw, 10)
    } else if (a.startsWith("-")) {
      throw new PluginUsageError(`unknown flag "${a}"`)
    } else if (id === undefined) {
      id = a
    } else {
      throw new PluginUsageError(`unexpected argument "${a}"`)
    }
  }
  if (!id) throw new PluginUsageError("log needs a plugin id")
  return { id, count }
}

function parsePaneOpenArgs(args: readonly string[]): {
  positional?: string
  pluginId?: string
  entrypoint?: string
  task?: string
} {
  let positional: string | undefined
  let pluginId: string | undefined
  let entrypoint: string | undefined
  let task: string | undefined
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    const need = (): string => {
      const v = args[++i]
      if (v === undefined) throw new PluginUsageError(`${a} requires a value`)
      return v
    }
    if (a === "--plugin") pluginId = need()
    else if (a.startsWith("--plugin=")) pluginId = a.slice("--plugin=".length)
    else if (a === "--entrypoint") entrypoint = need()
    else if (a.startsWith("--entrypoint=")) entrypoint = a.slice("--entrypoint=".length)
    else if (a === "--task") task = need()
    else if (a.startsWith("--task=")) task = a.slice("--task=".length)
    else if (a.startsWith("-")) throw new PluginUsageError(`unknown flag "${a}"`)
    else if (positional === undefined) positional = a
    else throw new PluginUsageError(`unexpected argument "${a}"`)
  }
  return { positional, pluginId, entrypoint, task }
}

export async function runPluginSubcommand(rest: string[]): Promise<void> {
  const [command, ...args] = rest
  if (command !== undefined && !SUBCOMMAND_VERBS.plugin.includes(command)) {
    const isHelp = command === "help" || command === "--help" || command === "-h"
    printUsage(isHelp ? process.stdout : process.stderr)
    if (!isHelp) process.exit(2)
    return
  }
  if (command !== undefined && command !== "action" && (args.includes("--help") || args.includes("-h"))) {
    printUsage(process.stdout)
    return
  }
  try {
    switch (command) {
      case "install": {
        const parsed = parseInstallArgs(args)
        if (isBuiltinModId(parsed.spec)) {
          console.log(setBuiltinMod(parsed.spec, true))
          return
        }
        await installPlugin(parsed.spec, { yes: parsed.yes, ref: parsed.ref })
        return
      }
      case "link": {
        if (!args[0]) throw new PluginUsageError("link needs a directory")
        linkPlugin(args[0])
        return
      }
      case "list":
        listPlugins()
        return
      case "search": {
        const { searchMarketplace } = await import("./plugin-search.ts")
        await searchMarketplace(args.find((a) => !a.startsWith("-")))
        return
      }
      case "outdated": {
        const { printOutdated } = await import("./plugin-update.ts")
        printOutdated()
        return
      }
      case "update": {
        const { updatePlugins } = await import("./plugin-update.ts")
        await updatePlugins(
          args.filter((a) => !a.startsWith("-")),
          { all: args.includes("--all"), yes: args.includes("--yes") || args.includes("-y") },
        )
        return
      }
      case "enable":
      case "disable": {
        if (!args[0]) throw new PluginUsageError(`${command} needs a plugin id`)
        if (isBuiltinModId(args[0])) console.log(setBuiltinMod(args[0], command === "enable"))
        else setEnabled(args[0], command === "enable")
        return
      }
      case "unlink": {
        if (!args[0]) throw new PluginUsageError("unlink needs a plugin id")
        unlink(args[0])
        return
      }
      case "uninstall": {
        if (!args[0]) throw new PluginUsageError("uninstall needs a plugin id or owner/repo spec")
        if (isBuiltinModId(args[0])) console.log(setBuiltinMod(args[0], false))
        else uninstall(args[0])
        return
      }
      case "config-dir": {
        if (!args[0]) throw new PluginUsageError("config-dir needs a plugin id")
        requireEntry(args[0])
        console.log(pluginConfigDir(args[0]))
        return
      }
      case "log": {
        const { id, count } = parseLogArgs(args)
        tailLog(id, count)
        return
      }
      case "pane": {
        const [sub, ...paneArgs] = args
        if (sub === "open") {
          const parsed = parsePaneOpenArgs(paneArgs)
          let pluginId = parsed.pluginId
          let entrypoint = parsed.entrypoint
          if (!pluginId || !entrypoint) {
            if (!parsed.positional) {
              throw new PluginUsageError(
                "pane open needs <plugin-id.pane-id> (or --plugin <id> --entrypoint <pane-id>) [--task <task-id>]",
              )
            }
            ;({ pluginId, entrypoint } = resolvePaneQualified(parsed.positional))
          }
          await openPane(pluginId, entrypoint, parsed.task)
          return
        }
        printUsage(process.stderr)
        process.exit(2)
        return
      }
      case "action": {
        const [sub, ...actionArgs] = args
        if (!sub || sub === "--help" || sub === "-h" || sub === "help") {
          printUsage(sub ? process.stdout : process.stderr)
          if (!sub) process.exit(2)
          return
        }
        if (sub === "list") {
          if (actionArgs.includes("--help") || actionArgs.includes("-h")) {
            printUsage(process.stdout)
            return
          }
          listActions(flagValue(actionArgs, "--plugin"))
          return
        }
        if (sub === "invoke") {
          if (!actionArgs[0] || actionArgs[0] === "--help" || actionArgs[0] === "-h") {
            if (actionArgs[0]) {
              printUsage(process.stdout)
              return
            }
            throw new PluginUsageError("action invoke needs <plugin-id.action-id>")
          }
          invokeAction(actionArgs[0], actionArgs.slice(1))
          return
        }
        printUsage(process.stderr)
        process.exit(2)
        return
      }
      default: {
        const isHelp = command === undefined || command === "help" || command === "--help" || command === "-h"
        printUsage(isHelp ? process.stdout : process.stderr)
        if (!isHelp) process.exit(2)
        return
      }
    }
  } catch (err) {
    if (err instanceof PluginUsageError) {
      console.error(`${CLI_NAME} plugin: ${err.message}\nRun ${CLI_NAME} plugin --help for usage.`)
      process.exit(2)
    }
    if (err instanceof PluginCliError) {
      console.error(`${CLI_NAME} plugin: ${err.message}\nRun ${CLI_NAME} plugin --help for usage.`)
      process.exit(1)
    }
    console.error(`${CLI_NAME} plugin: ${errorMessage(err)}\n${failureHint(err, CLI_NAME)}`)
    process.exit(1)
  }
}
