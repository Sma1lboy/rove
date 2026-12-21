import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { isObject } from "@sma1lboy/rove-core/lib/pure/is-object.ts"
import { vendorConfigHome, vendorWriteHomeDeps } from "../../core/vendor-home.ts"
import { hasRoveActivityHooks } from "../../hooks/json-hooks.ts"
import { CLAUDE_HOOK_EVENT_MAP, claudeSettingsPath } from "./hook-config.ts"

const PLUGIN_NAME = "rove"

function readSettings(path: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as unknown
    return isObject(parsed) ? parsed : null
  } catch {
    return null
  }
}

export function isRovePluginEnabled(settingsFilePath: string = claudeSettingsPath()): boolean {
  const settings = readSettings(settingsFilePath)
  if (!settings || !isObject(settings.enabledPlugins)) return false
  return Object.entries(settings.enabledPlugins).some(([key, on]) => on === true && key.split("@")[0] === PLUGIN_NAME)
}

export interface MigrationFindings {
  readonly legacyHooks: boolean
  readonly legacySkillDirs: readonly string[]
}

export function detectLegacyInstalls(opts: { settingsFilePath?: string; home?: string } = {}): MigrationFindings {
  const settingsFilePath = opts.settingsFilePath ?? claudeSettingsPath()
  const settings = readSettings(settingsFilePath)
  const legacyHooks =
    settings !== null && (hasRoveActivityHooks(settings, CLAUDE_HOOK_EVENT_MAP) || settingsHasWorktreeWatch(settings))
  const skillDir = join(vendorConfigHome("claude", vendorWriteHomeDeps(opts.home)), "skills", "rove")
  const legacySkillDirs = existsSync(join(skillDir, "SKILL.md")) ? [skillDir] : []
  return { legacyHooks, legacySkillDirs }
}

function settingsHasWorktreeWatch(settings: Record<string, unknown>): boolean {
  const hooks = isObject(settings.hooks) ? settings.hooks : {}
  return Object.values(hooks).some(
    (groups) =>
      Array.isArray(groups) &&
      groups.some(
        (g) =>
          isObject(g) &&
          Array.isArray(g.hooks) &&
          g.hooks.some(
            (h) =>
              isObject(h) &&
              typeof h.command === "string" &&
              h.command.includes("worktree-created") &&
              !h.command.includes("CLAUDE_PLUGIN_ROOT"),
          ),
      ),
  )
}

export function migrationHint(findings: MigrationFindings, cliName: string): string | null {
  if (!findings.legacyHooks && findings.legacySkillDirs.length === 0) return null
  const lines = [`${cliName}: the Rove Claude Code plugin is enabled, but legacy installs remain:`]
  if (findings.legacyHooks) {
    lines.push(
      "  • ~/.claude/settings.json still has the settings-managed Rove hooks (every event fires TWICE).",
      `    Run \`${cliName} hook cleanup\` to remove them (only Rove's own entries are touched).`,
    )
  }
  for (const dir of findings.legacySkillDirs) {
    lines.push(
      `  • legacy skill copy at ${dir} (the plugin bundles the skill — two copies double-register).`,
      `    Remove that directory to keep the plugin's copy only.`,
    )
  }
  lines.push("  Reading this inside a session? Just ask your agent to run the cleanup for you.")
  return `${lines.join("\n")}\n`
}
