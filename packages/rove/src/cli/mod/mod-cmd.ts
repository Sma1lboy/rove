import { failureHint } from "../../lib/failure-hint"

import { spawnSync } from "node:child_process"
import { readFileSync, rmSync } from "node:fs"
import { SUBCOMMAND_VERBS } from "@sma1lboy/rove-api/cli/subcommands.ts"
import { flagValue } from "@sma1lboy/rove-core/lib/pure/argv.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"
import { updateModRegistry } from "@sma1lboy/rove-core/state/integrations/mod-registry.ts"
import { defaultDaemonSocketPath } from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"
import { type BuiltinModId, isBuiltinModId } from "@sma1lboy/rove-daemon/mods/builtin-mods.ts"
import { buildModEnv } from "@sma1lboy/rove-daemon/mods/env.ts"
import {
  type ModManifest,
  type ModPlatform,
  currentModPlatform,
  qualifiedActionId,
  readModManifest,
  supportsPlatform,
} from "@sma1lboy/rove-daemon/mods/manifest.ts"
import { modCheckoutDir, modConfigDir, modLogPath } from "@sma1lboy/rove-daemon/mods/mod-paths.ts"
import { buildPaneArgv } from "@sma1lboy/rove-daemon/mods/pane-command.ts"
import { type ModRegistryEntry, loadModRegistry, removeModEntry } from "@sma1lboy/rove-daemon/mods/registry.ts"
import { resolveModBinPath } from "./mod-bin-path.ts"
import { builtinModRows, setBuiltinMod } from "./mod-builtin.ts"
import { ModCliError, installMod, linkMod } from "./mod-install.ts"

const isBuiltin = (id: string): id is BuiltinModId =>
  isBuiltinModId(id) && !loadModRegistry().mods.some((mod) => mod.id === id)

const CLI_NAME = ROVE_PRODUCT_NAME

export function modUsage(): string {
  return [
    `usage: ${CLI_NAME} mod <command>`,
    "",
    "  install <owner/repo[/subdir]> [--yes] [--ref <rev>]   clone from GitHub, preview, build, register",
    "  install kanban | issues | magpie                      install a first-party mod (uninstall keeps its data)",
    "  link <dir>                                            register a local mod directory (dev)",
    "  list                                                  first-party mods, installed + linked mods",
    "  search [query]                                        browse the marketplace (GitHub topic rove-mod)",
    "  outdated                                              check GitHub-installed mods against upstream",
    "  update <id…> | --all [--yes]                          reinstall stale mods from GitHub",
    "  enable <id> | disable <id>                            toggle a mod without unregistering it",
    "  unlink <id>                                           unregister a linked mod (files untouched)",
    "  uninstall <id-or-spec>                                unregister + remove the managed checkout",
    "  config-dir <id>                                       print the mod's config directory",
    "  log <id> [-n <count>]                                 tail the mod's command-run log",
    "  action list [--mod <id>]                           declared actions",
    "  action invoke <mod-id.action-id>                   run an action now",
    "  pane open <mod-id.pane-id> [--task <task-id>]      open a mod pane as a terminal tab (JSON:",
    "                                                        clients — 0 = no attached UI performed the split)",
    "  widget <mod-id.widget-id>                          run an iPhone widget's command once and check what it prints",
    "",
    "Marketplace: https://github.com/topics/rove-mod",
    "",
  ].join("\n")
}

function printUsage(out: NodeJS.WriteStream): void {
  out.write(modUsage())
}

interface LoadedEntry {
  readonly entry: ModRegistryEntry
  readonly manifest: ModManifest | undefined
}

function loadAll(): LoadedEntry[] {
  return loadModRegistry().mods.map((entry) => {
    try {
      return { entry, manifest: readModManifest(entry.root).manifest }
    } catch {
      return { entry, manifest: undefined }
    }
  })
}

function requireEntry(id: string): ModRegistryEntry {
  const entry = loadModRegistry().mods.find((p) => p.id === id)
  if (!entry) throw new ModCliError(`no mod registered as \`${id}\`; see \`${CLI_NAME} mod list\``)
  return entry
}

function listMods(): void {
  for (const row of builtinModRows()) console.log(row)
  const all = loadAll()
  if (all.length === 0) {
    console.log(
      `no other mods installed. Try: ${CLI_NAME} mod install <owner/repo> — browse the \`rove-mod\` GitHub topic.`,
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
  updateModRegistry((registry) => ({
    mods: registry.mods.map((p) => (p.id === id ? { ...p, enabled } : p)),
  }))
  console.log(`${enabled ? "enabled" : "disabled"} ${id}`)
}

function unlink(id: string): void {
  const entry = requireEntry(id)
  if (entry.source.kind !== "link") throw new ModCliError(`\`${id}\` is a GitHub install; use uninstall`)
  updateModRegistry((registry) => removeModEntry(registry, id))
  console.log(`unlinked ${id} (files untouched at ${entry.root})`)
}

function uninstall(idOrSpec: string): void {
  const registry = loadModRegistry()
  const entry = registry.mods.find(
    (p) => p.id === idOrSpec || (p.source.kind === "github" && p.source.spec === idOrSpec),
  )
  if (!entry) throw new ModCliError(`no mod registered as \`${idOrSpec}\``)
  if (entry.source.kind === "link") throw new ModCliError(`\`${entry.id}\` is linked; use unlink`)
  updateModRegistry((fresh) => removeModEntry(fresh, entry.id))
  rmSync(modCheckoutDir(entry.id), { recursive: true, force: true })
  console.log(`uninstalled ${entry.id} (config/state kept under ~/.rove/mods/${entry.id}/)`)
}

function listActions(modFilter?: string): void {
  for (const { entry, manifest } of loadAll()) {
    if (!manifest || (modFilter && entry.id !== modFilter)) continue
    for (const action of manifest.actions) {
      console.log(`${qualifiedActionId(entry.id, action.id)}  ${action.title}`)
    }
  }
}

function findByLongestModPrefix<T>(
  qualified: string,
  options: { enabledOnly?: boolean },
  findItem: (manifest: ModManifest, suffix: string) => T | undefined,
): { entry: ModRegistryEntry; manifest: ModManifest; item: T } | undefined {
  type LoadedWithManifest = { readonly entry: ModRegistryEntry; readonly manifest: ModManifest }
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
  item: { readonly platforms?: readonly ModPlatform[] },
  manifest: ModManifest,
): void {
  if (supportsPlatform(item, manifest, currentModPlatform())) return
  const declared = (item.platforms ?? manifest.platforms ?? []).join(", ")
  throw new ModCliError(`\`${label}\` is not supported on this platform (declares ${declared})`)
}

function invokeAction(qualified: string, extraArgs: string[]): void {
  const hit = findByLongestModPrefix(qualified, { enabledOnly: true }, (manifest, actionId) =>
    manifest.actions.find((a) => a.id === actionId),
  )
  if (!hit) throw new ModCliError(`no action \`${qualified}\`; see \`${CLI_NAME} mod action list\``)
  assertPlatformSupported(qualified, hit.item, hit.manifest)

  const action = hit.item
  const [cmd, ...args] = [...action.command, ...extraArgs]
  const res = spawnSync(cmd as string, args, {
    cwd: hit.entry.root,
    stdio: "inherit",
    env: buildModEnv({
      socketPath: defaultDaemonSocketPath(),
      binPath: resolveModBinPath(),
      modId: hit.entry.id,
      modRoot: hit.entry.root,
      extra: { ROVE_MOD_ACTION_ID: action.id, ROVE_MOD_INVOKE_CWD: process.cwd() },
    }),
  })
  process.exit(res.status ?? 1)
}

function resolvePaneQualified(qualified: string): { modId: string; entrypoint: string } {
  const hit = findByLongestModPrefix(qualified, { enabledOnly: false }, (manifest, entrypoint) =>
    manifest.panes.find((p) => p.id === entrypoint),
  )
  if (!hit) throw new ModCliError(`no pane \`${qualified}\`; see \`${CLI_NAME} mod list\``)
  return { modId: hit.entry.id, entrypoint: hit.item.id }
}

async function openPane(modId: string, entrypoint: string, taskFlag: string | undefined): Promise<void> {
  const loaded = loadAll().find(({ entry }) => entry.id === modId)
  if (!loaded?.manifest) throw new ModCliError(`no mod \`${modId}\` (or its manifest is unreadable)`)
  if (!loaded.entry.enabled) throw new ModCliError(`\`${modId}\` is disabled`)
  const pane = loaded.manifest.panes.find((p) => p.id === entrypoint)
  if (!pane) throw new ModCliError(`no pane \`${entrypoint}\` in \`${modId}\`; declare it under [[panes]]`)
  assertPlatformSupported(`${modId}.${pane.id}`, pane, loaded.manifest)

  const { openDaemonSession, resolveActiveTaskId } = await import("@sma1lboy/rove-core/client/daemon-session.ts")
  const session = await openDaemonSession({ mode: "start" })
  try {
    const taskId = taskFlag ?? (await resolveActiveTaskId(session.client))
    if (!taskId) throw new ModCliError("no active task; pass --task <id>")
    const argv = buildPaneArgv(loaded.entry.id, loaded.entry.root, pane, {
      socketPath: defaultDaemonSocketPath(),
      binPath: resolveModBinPath(),
      taskId,
    })
    const reply = (await session.client.request("tab.open", {
      taskId,
      argv,
      title: pane.title,
      placement: pane.placement,
    })) as Record<string, unknown> | undefined
    console.log(JSON.stringify({ ...reply, ok: true, pane: `${modId}.${pane.id}`, taskId, title: pane.title }))
  } finally {
    session.close()
  }
}

function tailLog(id: string, count: number): void {
  requireEntry(id)
  let text: string
  try {
    text = readFileSync(modLogPath(id), "utf8")
  } catch {
    console.log("(no runs logged yet)")
    return
  }
  const lines = text.trimEnd().split("\n")
  for (const line of lines.slice(-count)) console.log(line)
}

class ModUsageError extends Error {}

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
      if (next === undefined) throw new ModUsageError("--ref requires a value")
      ref = next
    } else if (a.startsWith("--ref=")) {
      ref = a.slice("--ref=".length)
      if (!ref) throw new ModUsageError("--ref requires a value")
    } else if (a.startsWith("-")) {
      throw new ModUsageError(`unknown flag "${a}"`)
    } else if (spec === undefined) {
      spec = a
    } else {
      throw new ModUsageError(`unexpected argument "${a}"`)
    }
  }
  if (!spec) throw new ModUsageError("install needs <owner/repo[/subdir]>")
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
        throw new ModUsageError(`${a} requires a positive integer`)
      }
      count = Number.parseInt(raw, 10)
    } else if (a.startsWith("--lines=") || a.startsWith("-n=")) {
      const raw = a.slice(a.indexOf("=") + 1)
      if (!/^\d+$/.test(raw) || Number.parseInt(raw, 10) <= 0) {
        throw new ModUsageError(`${a.slice(0, a.indexOf("="))} requires a positive integer`)
      }
      count = Number.parseInt(raw, 10)
    } else if (a.startsWith("-")) {
      throw new ModUsageError(`unknown flag "${a}"`)
    } else if (id === undefined) {
      id = a
    } else {
      throw new ModUsageError(`unexpected argument "${a}"`)
    }
  }
  if (!id) throw new ModUsageError("log needs a mod id")
  return { id, count }
}

function parsePaneOpenArgs(args: readonly string[]): {
  positional?: string
  modId?: string
  entrypoint?: string
  task?: string
} {
  let positional: string | undefined
  let modId: string | undefined
  let entrypoint: string | undefined
  let task: string | undefined
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    const need = (): string => {
      const v = args[++i]
      if (v === undefined) throw new ModUsageError(`${a} requires a value`)
      return v
    }
    if (a === "--mod") modId = need()
    else if (a.startsWith("--mod=")) modId = a.slice("--mod=".length)
    else if (a === "--entrypoint") entrypoint = need()
    else if (a.startsWith("--entrypoint=")) entrypoint = a.slice("--entrypoint=".length)
    else if (a === "--task") task = need()
    else if (a.startsWith("--task=")) task = a.slice("--task=".length)
    else if (a.startsWith("-")) throw new ModUsageError(`unknown flag "${a}"`)
    else if (positional === undefined) positional = a
    else throw new ModUsageError(`unexpected argument "${a}"`)
  }
  return { positional, modId, entrypoint, task }
}

async function runModPaneCmd(args: string[]): Promise<void> {
  const [sub, ...paneArgs] = args
  if (sub === "open") {
    const parsed = parsePaneOpenArgs(paneArgs)
    let modId = parsed.modId
    let entrypoint = parsed.entrypoint
    if (!modId || !entrypoint) {
      if (!parsed.positional) {
        throw new ModUsageError(
          "pane open needs <mod-id.pane-id> (or --mod <id> --entrypoint <pane-id>) [--task <task-id>]",
        )
      }
      ;({ modId, entrypoint } = resolvePaneQualified(parsed.positional))
    }
    await openPane(modId, entrypoint, parsed.task)
    return
  }
  printUsage(process.stderr)
  process.exit(2)
}

function runModActionCmd(args: string[]): void {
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
    listActions(flagValue(actionArgs, "--mod"))
    return
  }
  if (sub === "invoke") {
    if (!actionArgs[0] || actionArgs[0] === "--help" || actionArgs[0] === "-h") {
      if (actionArgs[0]) {
        printUsage(process.stdout)
        return
      }
      throw new ModUsageError("action invoke needs <mod-id.action-id>")
    }
    invokeAction(actionArgs[0], actionArgs.slice(1))
    return
  }
  printUsage(process.stderr)
  process.exit(2)
}

async function runModWidgetCmd(qualified: string | undefined): Promise<void> {
  if (!qualified) throw new ModUsageError("widget needs <mod-id.widget-id>")
  const hit = findByLongestModPrefix(qualified, { enabledOnly: false }, (m, id) => m.widgets.find((w) => w.id === id))
  if (!hit) throw new ModCliError(`no widget \`${qualified}\`; declare it under [[widgets]]`)
  assertPlatformSupported(qualified, hit.item, hit.manifest)
  const { checkWidget } = await import("./mod-widget.ts")
  await checkWidget(hit.entry, hit.item)
}

async function dispatchModCommand(command: string | undefined, args: string[]): Promise<void> {
  switch (command) {
    case "install": {
      const parsed = parseInstallArgs(args)
      if (isBuiltin(parsed.spec)) {
        console.log(setBuiltinMod(parsed.spec, true))
        return
      }
      await installMod(parsed.spec, { yes: parsed.yes, ref: parsed.ref })
      return
    }
    case "link": {
      if (!args[0]) throw new ModUsageError("link needs a directory")
      linkMod(args[0])
      return
    }
    case "list":
      listMods()
      return
    case "search": {
      const { searchMarketplace } = await import("./mod-search.ts")
      await searchMarketplace(args.find((a) => !a.startsWith("-")))
      return
    }
    case "outdated": {
      const { printOutdated } = await import("./mod-update.ts")
      printOutdated()
      return
    }
    case "update": {
      const { updateMods } = await import("./mod-update.ts")
      await updateMods(
        args.filter((a) => !a.startsWith("-")),
        { all: args.includes("--all"), yes: args.includes("--yes") || args.includes("-y") },
      )
      return
    }
    case "enable":
    case "disable": {
      if (!args[0]) throw new ModUsageError(`${command} needs a mod id`)
      if (isBuiltin(args[0])) console.log(setBuiltinMod(args[0], command === "enable"))
      else setEnabled(args[0], command === "enable")
      return
    }
    case "unlink": {
      if (!args[0]) throw new ModUsageError("unlink needs a mod id")
      unlink(args[0])
      return
    }
    case "uninstall": {
      if (!args[0]) throw new ModUsageError("uninstall needs a mod id or owner/repo spec")
      if (isBuiltin(args[0])) console.log(setBuiltinMod(args[0], false))
      else uninstall(args[0])
      return
    }
    case "config-dir": {
      if (!args[0]) throw new ModUsageError("config-dir needs a mod id")
      requireEntry(args[0])
      console.log(modConfigDir(args[0]))
      return
    }
    case "log": {
      const { id, count } = parseLogArgs(args)
      tailLog(id, count)
      return
    }
    case "pane":
      await runModPaneCmd(args)
      return
    case "action":
      runModActionCmd(args)
      return
    case "widget":
      await runModWidgetCmd(args[0])
      return
    default: {
      const isHelp = command === undefined || command === "help" || command === "--help" || command === "-h"
      printUsage(isHelp ? process.stdout : process.stderr)
      if (!isHelp) process.exit(2)
    }
  }
}

export async function runModSubcommand(rest: string[]): Promise<void> {
  const [command, ...args] = rest
  if (command !== undefined && !SUBCOMMAND_VERBS.mod.includes(command)) {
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
    await dispatchModCommand(command, args)
  } catch (err) {
    if (err instanceof ModUsageError) {
      console.error(`${CLI_NAME} mod: ${err.message}\nRun ${CLI_NAME} mod --help for usage.`)
      process.exit(2)
    }
    if (err instanceof ModCliError) {
      console.error(`${CLI_NAME} mod: ${err.message}\nRun ${CLI_NAME} mod --help for usage.`)
      process.exit(1)
    }
    console.error(`${CLI_NAME} mod: ${errorMessage(err)}\n${failureHint(err, CLI_NAME)}`)
    process.exit(1)
  }
}
