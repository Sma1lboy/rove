import { readFileSync } from "node:fs"
import { ENGINE_ACTIVITY_KINDS } from "@sma1lboy/rove-core/engine/hooks/hook-events.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { type SkillCopyState, engineSkillDir, readSkillCopy } from "../../lib/node/skill-install.ts"
import { engineEntry } from "../core/registry.ts"
import { type EngineHookAdapter, activityHookAdapters } from "../hooks/hook-adapter.ts"
import { hookConfigIssues } from "../hooks/hook-config-check.ts"
import { ROVE_HOOK_VERSION } from "../hooks/json-hooks.ts"

export type HookInstallState = "installed" | "outdated" | "not-installed"

const VERB_ALTERNATION = ENGINE_ACTIVITY_KINDS.join("|")

const HOOK_CALL = new RegExp(String.raw`\bhook\s+(?:${VERB_ALTERNATION})\b([^"'\n]*)`, "g")
const VERSION_FLAG = /--hook-version[ =]+(\d+)/
const EXTENSION_VERSION = /ROVE_HOOK_VERSION=(\d+)/
const EXTENSION_BANNER = /Rove activity hook/

export function readHookInstallState(text: string, current: number = ROVE_HOOK_VERSION): HookInstallState {
  const stamped = EXTENSION_VERSION.exec(text)
  if (stamped) return Number(stamped[1]) === current ? "installed" : "outdated"
  if (EXTENSION_BANNER.test(text)) return "outdated"
  let found = false
  for (const match of text.matchAll(HOOK_CALL)) {
    found = true
    const version = VERSION_FLAG.exec(match[1] ?? "")
    if (!version || Number(version[1]) !== current) return "outdated"
  }
  return found ? "installed" : "not-installed"
}

export function installedHookState(adapter: EngineHookAdapter): HookInstallState {
  try {
    return readHookInstallState(readFileSync(adapter.hookSourcePath?.() ?? adapter.globalSettingsPath(), "utf8"))
  } catch {
    return "not-installed"
  }
}

export interface EngineIntegration {
  readonly vendor: VendorId
  readonly hooksSupported: boolean
  readonly setupCommand?: string
  readonly hookState: HookInstallState
  readonly hookFile: string
  readonly markers: boolean
  readonly screen: boolean
  readonly configIssue?: string
  readonly skillDir: string
  readonly skillState: SkillCopyState
}

function integrationFor(
  vendor: VendorId,
  adapter: EngineHookAdapter | undefined,
  issues: ReadonlyMap<string, string>,
): EngineIntegration {
  const entry = engineEntry(vendor)
  const hooksSupported = adapter !== undefined
  const hookFile = adapter?.globalSettingsPath() ?? ""
  const configIssue = hookFile ? issues.get(hookFile) : undefined
  const skillDir = engineSkillDir(vendor) ?? ""
  return {
    vendor,
    hooksSupported,
    ...(adapter?.setupCommand ? { setupCommand: adapter.setupCommand } : {}),
    hookState: adapter ? installedHookState(adapter) : "not-installed",
    hookFile,
    markers: entry.createTurnDetector().supportsCompletionMarkers(),
    screen: entry.screenManifest !== undefined,
    ...(configIssue ? { configIssue } : {}),
    skillDir,
    skillState: skillDir ? readSkillCopy(skillDir).state : "not-installed",
  }
}

export function engineIntegrations(vendors: readonly VendorId[]): EngineIntegration[] {
  const issues = new Map(hookConfigIssues().map((issue) => [issue.file, issue.reason]))
  const adapters = new Map(activityHookAdapters().map((adapter) => [adapter.vendor, adapter]))
  return vendors.map((vendor) => integrationFor(vendor, adapters.get(vendor), issues))
}

export function enginesNeedingHookInstall(rows: readonly EngineIntegration[]): readonly VendorId[] {
  return rows.filter((row) => row.hooksSupported && row.hookState !== "installed").map((row) => row.vendor)
}

export function enginesNeedingSkillInstall(rows: readonly EngineIntegration[]): readonly VendorId[] {
  return rows.filter((row) => row.skillDir && row.skillState !== "installed").map((row) => row.vendor)
}

export function enginesWithHooksInstalled(rows: readonly EngineIntegration[]): readonly VendorId[] {
  return rows.filter((row) => row.hooksSupported && row.hookState !== "not-installed").map((row) => row.vendor)
}
