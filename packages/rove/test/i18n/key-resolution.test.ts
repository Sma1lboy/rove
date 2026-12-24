import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { guideCategory, scopeCategory } from "@sma1lboy/rove-client/keys/help-groups.ts"
import { RoveKeymap } from "@sma1lboy/rove-client/keys/keybindings.ts"
import type { RoveBindingScope } from "@sma1lboy/rove-client/keys/keybindings.ts"
import { SECTIONS } from "@sma1lboy/rove-client/settings/model.ts"
import { en } from "@sma1lboy/rove-core/i18n/catalog.ts"
import type { AutomationRunStatus } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import { describe, expect, test } from "vitest"
import { DOW_CODES } from "../../src/tui/component/cron-segments"
import { UI_PREFS_FOCUS_ACCENT_SLOTS } from "../../src/tui/lib/apply-ui-prefs"

const SRC_ROOT = fileURLToPath(new URL("../../src", import.meta.url))

const TUI_ROOTS = [join(SRC_ROOT, "tui"), join(SRC_ROOT, "tui-react")]

const NAMESPACES = Object.keys(en)

function flatten(obj: unknown, prefix = "", out: Set<string> = new Set()): Set<string> {
  for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
    const path = prefix ? `${prefix}.${key}` : key
    if (value && typeof value === "object") flatten(value, path, out)
    else out.add(path)
  }
  return out
}

const VALID_KEYS = flatten(en)

function isI18nKey(key: string): boolean {
  return NAMESPACES.some((ns) => key === ns || key.startsWith(`${ns}.`))
}

function listSources(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) listSources(full, acc)
    else if (/\.(ts|tsx)$/.test(entry.name)) acc.push(full)
  }
  return acc
}

const T_CALL_RE = /\bt\(\s*["']([^"'\n]+)["']/g

const LABEL_KEY_RE = /\blabelKey:\s*["']([^"'\n]+)["']/g

function collectLiteralKeys(): Map<string, string[]> {
  const keyToFiles = new Map<string, string[]>()
  for (const root of TUI_ROOTS) {
    for (const file of listSources(root)) {
      const source = readFileSync(file, "utf8")
      const rel = file.slice(SRC_ROOT.length + 1)
      for (const re of [T_CALL_RE, LABEL_KEY_RE]) {
        for (const match of source.matchAll(re)) {
          const key = match[1] as string
          if (!isI18nKey(key)) continue
          const files = keyToFiles.get(key) ?? []
          if (!files.includes(rel)) files.push(rel)
          keyToFiles.set(key, files)
        }
      }
    }
  }
  return keyToFiles
}

const capitalize = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)

const RUN_STATUS_KEYS: Record<AutomationRunStatus, true> = {
  dispatched: true,
  skipped_cancelled: true,
  revived: true,
  skipped_precheck: true,
  skipped_blocked: true,
  skipped_missed: true,
  skipped_unavailable: true,
  dispatch_failed: true,
  ran: true,
  script_failed: true,
}
const AUTOMATION_RUN_STATUSES = Object.keys(RUN_STATUS_KEYS)

describe("i18n key resolution", () => {
  test('every literal t("…") key resolves in the English catalog', () => {
    const keyToFiles = collectLiteralKeys()
    expect(keyToFiles.size).toBeGreaterThan(0)

    const unresolved = [...keyToFiles.entries()]
      .filter(([key]) => !VALID_KEYS.has(key))
      .map(([key, files]) => `${key} (used in ${files.join(", ")})`)
      .sort()

    expect(unresolved).toEqual([])
  })

  test("every settings section id has a catalog label", () => {
    const unresolved = SECTIONS.map((s) => `settings.sections.${s.id}`).filter((key) => !VALID_KEYS.has(key))
    expect(unresolved).toEqual([])
  })

  test("every cron weekday code has a catalog phrase", () => {
    const unresolved = DOW_CODES.map((code) => `automations.schedule.dow.${code}`).filter((key) => !VALID_KEYS.has(key))
    expect(unresolved).toEqual([])
  })

  test("every daemon run status has a catalog label", () => {
    const unresolved = AUTOMATION_RUN_STATUSES.map((status) => `automations.runStatus.${status}`).filter(
      (key) => !VALID_KEYS.has(key),
    )
    expect(unresolved).toEqual([])
  })

  test("every focus-accent slot has a catalog label", () => {
    const unresolved = UI_PREFS_FOCUS_ACCENT_SLOTS.map((slot) => `settings.general.accent${capitalize(slot)}`).filter(
      (key) => !VALID_KEYS.has(key),
    )
    expect(unresolved).toEqual([])
  })
})

const HELP_SCOPES: readonly (RoveBindingScope | undefined)[] = [
  undefined,
  "global",
  "sidebar",
  "workspace",
  "files",
  "inbox",
  "terminal",
]

describe("keybinding catalog reachability", () => {
  test("every binding id has a keys.desc entry", () => {
    expect(RoveKeymap.length).toBeGreaterThan(0)
    const missing = RoveKeymap.map((binding) => binding.id)
      .filter((id) => !(id in en.keys.desc))
      .sort()

    expect(missing).toEqual([])
  })

  test("every keys.desc entry belongs to a binding id", () => {
    const ids = new Set(RoveKeymap.map((binding) => binding.id))
    const orphans = Object.keys(en.keys.desc)
      .filter((key) => !ids.has(key))
      .sort()

    expect(orphans).toEqual([])
  })

  test("every category header a surface can print has a keys.category entry", () => {
    const reachable = new Set<string>([
      ...HELP_SCOPES.map(scopeCategory),
      ...RoveKeymap.map((binding) => guideCategory(binding.id)),
      ...RoveKeymap.map((binding) => binding.category),
    ])
    const missing = [...reachable].filter((category) => !(category in en.keys.category)).sort()

    expect(missing).toEqual([])
  })

  test("every pane scope prints its own name as the section header", () => {
    const mislabelled = HELP_SCOPES.filter((scope) => scope !== undefined).filter(
      (scope) => scopeCategory(scope).toLowerCase() !== scope,
    )

    expect(mislabelled).toEqual([])
  })
})
