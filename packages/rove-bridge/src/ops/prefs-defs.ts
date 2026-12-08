import { constants, accessSync, readFileSync, statSync } from "node:fs"
import { isAbsolute } from "node:path"
import {
  DEFAULT_PREFIX_TAP_PRESENTATION,
  PREFIX_TAP_PRESENTATIONS,
  PREFIX_TAP_PRESENTATION_KEY,
  normalizePrefixTapPresentation,
} from "@sma1lboy/rove-client/keys/prefix-tap-presentation.ts"
import { appearanceChoices } from "@sma1lboy/rove-client/settings/appearance.ts"
import { DEFAULT_LOCALE, LOCALES, isLocaleId } from "@sma1lboy/rove-core/i18n/catalog.ts"
import {
  DEFAULT_EDITOR_KIND,
  EDITOR_CUSTOM_KEY,
  EDITOR_KINDS,
  EDITOR_KIND_KEY,
  normalizeEditorKind,
} from "@sma1lboy/rove-core/lib/editor-prefs.ts"
import { FINISHED_ALERTS_KEY } from "@sma1lboy/rove-core/lib/notify-state.ts"
import { defaultTransparentBackground } from "@sma1lboy/rove-core/lib/persisted-ui-prefs.ts"
import { RELEASE_CHANNELS } from "@sma1lboy/rove-core/release-channels.ts"
import { AUTO_STATUS_KEY } from "@sma1lboy/rove-core/state/auto-status.ts"
import { COLORBLIND_KEY, DEFAULT_COLORBLIND, normalizeColorblind } from "@sma1lboy/rove-core/state/colorblind.ts"
import { DISPATCHER_KEY } from "@sma1lboy/rove-core/state/dispatcher.ts"
import { DEFAULT_GLYPH_SET, GLYPH_SET_KEY, normalizeGlyphSet } from "@sma1lboy/rove-core/state/glyph-set.ts"
import { PERMISSION_BYPASS_KEY } from "@sma1lboy/rove-core/state/permission-bypass.ts"
import {
  DEFAULT_RUNNING_TITLE,
  RUNNING_TITLE_KEY,
  normalizeRunningTitle,
} from "@sma1lboy/rove-core/state/running-title.ts"
import {
  DEFAULT_SCROLLBACK_ROWS,
  SCROLLBACK_ROWS_KEY,
  SCROLLBACK_ROWS_MAX,
  SCROLLBACK_ROWS_MIN,
  normalizeScrollbackRows,
} from "@sma1lboy/rove-core/state/scrollback.ts"
import { RAIL_FOLD_STYLE_KEY } from "@sma1lboy/rove-core/state/sidebar-collapsed.ts"
import {
  DEFAULT_SOUND_VOLUME,
  SOUND_VOLUME_KEY,
  SOUND_VOLUME_STEPS,
  normalizeSoundVolume,
} from "@sma1lboy/rove-core/state/sound-volume.ts"
import { SPLIT_STYLE_KEY, normalizeSplitStyle } from "@sma1lboy/rove-core/state/split-style.ts"
import {
  STATUS_MARKS,
  STATUS_MARK_KEY,
  STATUS_MARK_NOTICE_KEY,
  normalizeStatusMark,
} from "@sma1lboy/rove-core/state/status-mark.ts"
import type { StateSnapshot } from "@sma1lboy/rove-core/state/store.ts"
import {
  TAB_STRIP_HIDE_SINGLE_KEY,
  TAB_STRIP_MODES,
  TAB_STRIP_MODE_KEY,
  resolveTabStripMode,
} from "@sma1lboy/rove-core/state/tab-strip.ts"
import { DEFAULT_TASK_COLORS, TASK_COLORS_KEY, normalizeTaskColors } from "@sma1lboy/rove-core/state/task-colors.ts"
import {
  UPDATE_CHANNEL_KEY,
  UPDATE_NOTIFY_KEY,
  normalizeReleaseChannel,
} from "@sma1lboy/rove-core/state/update-channel.ts"
import {
  USAGE_MASK_NAMES_KEY,
  USAGE_SHOWS,
  USAGE_SHOW_KEY,
  normalizeUsageShow,
} from "@sma1lboy/rove-core/state/usage-show.ts"
import {
  DEFAULT_WORKING_BORDER,
  WORKING_BORDER_KEY,
  normalizeWorkingBorder,
} from "@sma1lboy/rove-core/state/working-border.ts"
import {
  PROJECT_SIBLING_BASE,
  WORKTREE_BASE_CUSTOM_KEY,
  WORKTREE_BASE_KEY,
  type WorktreeBaseKind,
  hasProjectDirToken,
  worktreeBaseKindOf,
} from "@sma1lboy/rove-core/state/worktree-base.ts"
import {
  DEFAULT_THEME_MODE,
  FOCUS_ACCENT_SLOTS,
  THEME_MODES,
  THEME_MODE_PREFERENCES,
  THEME_PICK_KEYS,
  type ThemeJson,
  type ThemeMode,
  themePick,
  themeSupportsMode,
} from "@sma1lboy/rove-core/theme/theme-data.ts"
import { channelOf } from "@sma1lboy/rove-core/version.ts"
import { SESSION_SHELL_KEY, resolveSessionShell } from "@sma1lboy/rove-daemon/daemon/platform-shell"
import { BridgeError } from "../protocol.ts"

type Scalar = string | number | boolean
type WorkspaceViewPref = {
  readonly group?: (typeof WORKSPACE_GROUPS)[number]
  readonly sort?: (typeof RAIL_SORTS)[number]
}
type WorkspaceViewsPref = Readonly<Record<string, WorkspaceViewPref>>
type PrefValue = Scalar | WorkspaceViewsPref

const KEY_HINTS_ENABLED_KEY = "hints.keyboard.enabled"
const RAIL_SORTS = ["activity", "recent", "attention", "name", "default"] as const
const RAIL_GROUPS = ["project", "state", "latest"] as const
const WORKSPACE_GROUPS = ["project", "state"] as const
const MAX_RAIL_VIEWS = 200
const MAX_VIEW_KEY = 512
const MAX_FONT_FAMILY = 200
const STATUS_GLYPHS = ["dots", "moon"] as const
const TERM_FONT_WEIGHTS = [400, 500, 600] as const
const TERM_CURSOR_STYLES = ["block", "bar", "underline"] as const
const TERM_ENGINES = ["ghostty", "xterm"] as const
const SETTINGS_STYLES = ["window", "page"] as const
const oneOf =
  (choices: readonly string[], fallback: string) =>
  (raw: unknown): string =>
    choices.includes(raw as string) ? (raw as string) : fallback
const RAIL_FOLD_STYLES = appearanceChoices("railFold", []).map((c) => c.value as string)

function normalizeRailViews(raw: unknown): WorkspaceViewsPref {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {}
  const out: Record<string, WorkspaceViewPref> = {}
  for (const [key, entry] of Object.entries(raw)) {
    if (!key || key.length > MAX_VIEW_KEY || !entry || typeof entry !== "object" || Array.isArray(entry)) continue
    const obj = entry as Record<string, unknown>
    const group = WORKSPACE_GROUPS.includes(obj.group as (typeof WORKSPACE_GROUPS)[number])
      ? (obj.group as (typeof WORKSPACE_GROUPS)[number])
      : undefined
    const sort = RAIL_SORTS.includes(obj.sort as (typeof RAIL_SORTS)[number])
      ? (obj.sort as (typeof RAIL_SORTS)[number])
      : undefined
    if (group === undefined && sort === undefined) continue
    out[key] = { ...(group ? { group } : {}), ...(sort ? { sort } : {}) }
    if (Object.keys(out).length >= MAX_RAIL_VIEWS) break
  }
  return out
}

function checkRailViews(name: string, raw: unknown): WorkspaceViewsPref {
  const bad = (why: string): never => {
    throw new BridgeError("BAD_ARGS", `${name} ${why}`)
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) bad("must be an object")
  const entries = Object.entries(raw as Record<string, unknown>)
  if (entries.length > MAX_RAIL_VIEWS) bad(`must have at most ${MAX_RAIL_VIEWS} entries`)
  const out: Record<string, WorkspaceViewPref> = {}
  for (const [key, entry] of entries) {
    if (!key || key.length > MAX_VIEW_KEY) bad("keys must be non-empty strings")
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) bad("entries must be objects")
    const obj = entry as Record<string, unknown>
    const next: { group?: (typeof WORKSPACE_GROUPS)[number]; sort?: (typeof RAIL_SORTS)[number] } = {}
    if (obj.group !== undefined) {
      if (!WORKSPACE_GROUPS.includes(obj.group as (typeof WORKSPACE_GROUPS)[number]))
        bad(`group must be one of ${WORKSPACE_GROUPS.join("|")}`)
      next.group = obj.group as (typeof WORKSPACE_GROUPS)[number]
    }
    if (obj.sort !== undefined) {
      if (!RAIL_SORTS.includes(obj.sort as (typeof RAIL_SORTS)[number]))
        bad(`sort must be one of ${RAIL_SORTS.join("|")}`)
      next.sort = obj.sort as (typeof RAIL_SORTS)[number]
    }
    if (next.group !== undefined || next.sort !== undefined) out[key] = next
  }
  return out
}

interface Shared<T = PrefValue> {
  readonly read: (state: StateSnapshot) => T
  readonly write: (value: never, state: StateSnapshot) => StateSnapshot
}
interface InstalledTheme {
  readonly name: string
  readonly theme: ThemeJson
}
export type PrefDef =
  | (Shared<Scalar> & { readonly kind: "bool" })
  | (Shared<Scalar> & { readonly kind: "int"; readonly min: number; readonly max: number })
  | (Shared<Scalar> & {
      readonly kind: "enum"
      readonly choices: (themes: readonly InstalledTheme[]) => readonly Scalar[]
    })
  | (Shared<PrefValue> & { readonly kind: "custom"; readonly check: (name: string, value: unknown) => PrefValue })

const bool = (key: string, fallback: boolean): PrefDef => ({
  kind: "bool",
  read: (s) => (typeof s[key] === "boolean" ? (s[key] as boolean) : fallback),
  write: ((v: boolean) => ({ [key]: v })) as Shared["write"],
})

const choice = (
  key: string,
  choices: readonly Scalar[],
  read: (raw: unknown) => Scalar,
  stored: (value: never) => unknown = (v) => v,
): PrefDef => ({
  kind: "enum",
  choices: () => choices,
  read: (s) => read(s[key]),
  write: ((v: never) => ({ [key]: stored(v) })) as Shared["write"],
})

const appearance = (setting: Parameters<typeof appearanceChoices>[0]) =>
  appearanceChoices(setting, []).map((c) => c.value as Scalar)

const themePref = (mode: ThemeMode): PrefDef => ({
  kind: "enum",
  choices: (themes) => themes.filter((t) => themeSupportsMode(t.theme, mode)).map((t) => t.name),
  read: (s) => themePick(s, mode),
  write: ((v: string) => ({ [THEME_PICK_KEYS[mode]]: v })) as Shared["write"],
})

function hasBadFontChars(value: string): boolean {
  if (/[;{}]/.test(value)) return true
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code < 0x20 || code === 0x7f) return true
  }
  return false
}

function normalizeFontFamily(raw: unknown): string {
  if (typeof raw !== "string") return ""
  const trimmed = raw.trim()
  return trimmed.length <= MAX_FONT_FAMILY && !hasBadFontChars(trimmed) ? trimmed : ""
}

function checkFontFamily(name: string, raw: unknown): string {
  if (typeof raw !== "string") throw new BridgeError("BAD_ARGS", `${name} must be a string`)
  const trimmed = raw.trim()
  if (trimmed.length > MAX_FONT_FAMILY) {
    throw new BridgeError("BAD_ARGS", `${name} must be at most ${MAX_FONT_FAMILY} characters`)
  }
  if (hasBadFontChars(trimmed)) {
    throw new BridgeError("BAD_ARGS", `${name} must not contain control characters or ; { }`)
  }
  return trimmed
}

const fontPref = (key: string): PrefDef => ({
  kind: "custom",
  read: (s) => normalizeFontFamily(s[key]),
  check: checkFontFamily,
  write: ((v: string) => ({ [key]: v || undefined })) as Shared["write"],
})

const sizePref = (key: string, fallback: number, min: number, max: number): PrefDef => ({
  kind: "int",
  min,
  max,
  read: (s) => {
    const raw = s[key]
    return typeof raw === "number" && Number.isInteger(raw) && raw >= min && raw <= max ? raw : fallback
  },
  write: ((v: number) => ({ [key]: v === fallback ? undefined : v })) as Shared["write"],
})

const text = (raw: unknown): string => (typeof raw === "string" ? raw.trim() : "")

function worktreeKind(state: StateSnapshot): WorktreeBaseKind {
  return worktreeBaseKindOf(text(state[WORKTREE_BASE_KEY]))
}

export function worktreeCustomPath(state: StateSnapshot): string {
  return (
    text(state[WORKTREE_BASE_CUSTOM_KEY]) || (worktreeKind(state) === "custom" ? text(state[WORKTREE_BASE_KEY]) : "")
  )
}

const WORKTREE_KINDS: readonly WorktreeBaseKind[] = ["default", "nextToProject", "custom"]
const MAX_PATH = 1024

function checkPath(name: string, raw: unknown): string {
  if (typeof raw !== "string") throw new BridgeError("BAD_ARGS", `${name} must be a string`)
  const trimmed = raw.trim()
  if (trimmed.length > MAX_PATH || hasBadFontChars(trimmed)) throw new BridgeError("BAD_ARGS", `${name} is not a path`)
  return trimmed
}

function isProgram(path: string): boolean {
  try {
    accessSync(path, constants.X_OK)
    return statSync(path).isFile()
  } catch {
    return false
  }
}

function checkShell(name: string, raw: unknown): string {
  const path = checkPath(name, raw)
  if (path && !(isAbsolute(path) && isProgram(path)))
    throw new BridgeError("BAD_ARGS", `${name}: ${path} is not a program on this computer; give its full path`)
  return path
}

function checkWorktreeCustom(name: string, raw: unknown): string {
  const path = checkPath(name, raw)
  const rooted = isAbsolute(path) || path === "~" || path.startsWith("~/") || hasProjectDirToken(path)
  if (path && !rooted) throw new BridgeError("BAD_ARGS", `${name} must be a full path, or start with ~ or $project_dir`)
  return path
}

let shellsCache: { mtimeMs: number; size: number; list: string[] } | null = null

function installedShells(): string[] {
  try {
    const info = statSync("/etc/shells", { throwIfNoEntry: false })
    if (!info) return []
    if (shellsCache && shellsCache.mtimeMs === info.mtimeMs && shellsCache.size === info.size) {
      return [...shellsCache.list]
    }
    const listed = readFileSync("/etc/shells", "utf8")
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.startsWith("/") && isProgram(line))
    const unique = [...new Set(listed)]
    shellsCache = { mtimeMs: info.mtimeMs, size: info.size, list: unique }
    return [...unique]
  } catch {
    return []
  }
}

export const PREF_DEFS: Readonly<Record<string, PrefDef>> = {
  locale: choice(
    "locale",
    LOCALES.map((l) => l.id),
    (raw) => (isLocaleId(raw) ? raw : DEFAULT_LOCALE),
  ),
  theme: {
    kind: "enum",
    choices: (themes) => themes.map((t) => t.name),
    read: (s) => themePick(s, "dark"),
    write: ((v: string) => Object.fromEntries(THEME_MODES.map((m) => [THEME_PICK_KEYS[m], v]))) as Shared["write"],
  },
  themeLight: themePref("light"),
  themeDark: themePref("dark"),
  themeMode: choice("themeMode", THEME_MODE_PREFERENCES, (raw) =>
    (THEME_MODE_PREFERENCES as readonly unknown[]).includes(raw) ? (raw as string) : DEFAULT_THEME_MODE,
  ),
  transparent: bool("transparentBackground", defaultTransparentBackground()),
  focusAccent: choice("focusAccent", FOCUS_ACCENT_SLOTS, (raw) =>
    (FOCUS_ACCENT_SLOTS as readonly unknown[]).includes(raw) ? (raw as string) : "primary",
  ),
  splitStyle: choice(SPLIT_STYLE_KEY, appearance("splitStyle"), normalizeSplitStyle),
  railFold: choice(RAIL_FOLD_STYLE_KEY, RAIL_FOLD_STYLES, (raw) =>
    RAIL_FOLD_STYLES.includes(raw as string) ? (raw as string) : "glyphs",
  ),
  workingBorder: choice(WORKING_BORDER_KEY, appearance("workingBorder"), (raw) =>
    normalizeWorkingBorder(raw ?? DEFAULT_WORKING_BORDER),
  ),
  taskColors: choice(TASK_COLORS_KEY, appearance("taskColors"), (raw) =>
    normalizeTaskColors(raw ?? DEFAULT_TASK_COLORS),
  ),
  glyphSet: choice(GLYPH_SET_KEY, appearance("glyphSet"), (raw) => normalizeGlyphSet(raw ?? DEFAULT_GLYPH_SET)),
  colorblind: choice(COLORBLIND_KEY, appearance("colorblind"), (raw) => normalizeColorblind(raw ?? DEFAULT_COLORBLIND)),
  runningTitle: choice(RUNNING_TITLE_KEY, appearance("runningTitle"), (raw) =>
    normalizeRunningTitle(raw ?? DEFAULT_RUNNING_TITLE),
  ),
  statusMark: choice(STATUS_MARK_KEY, STATUS_MARKS, normalizeStatusMark),
  statusMarkNoticeSeen: bool(STATUS_MARK_NOTICE_KEY, false),
  statusGlyph: choice("appearance.statusGlyph", STATUS_GLYPHS, oneOf(STATUS_GLYPHS, "dots")),
  sessionWave: bool("appearance.sessionWave", true),
  monoFont: fontPref("appearance.monoFont"),
  uiFont: fontPref("appearance.uiFont"),
  termFontSize: sizePref("appearance.termFontSize", 15, 9, 32),
  uiFontSize: sizePref("appearance.uiFontSize", 14, 11, 20),
  termFontWeight: choice("appearance.termFontWeight", TERM_FONT_WEIGHTS, (raw) =>
    (TERM_FONT_WEIGHTS as readonly unknown[]).includes(raw) ? (raw as number) : 400,
  ),
  termLineHeight: sizePref("appearance.termLineHeight", 115, 100, 200),
  termLetterSpacing: sizePref("appearance.termLetterSpacing", 0, 0, 8),
  fontLigatures: bool("appearance.fontLigatures", true),
  termCursorStyle: choice("appearance.termCursorStyle", TERM_CURSOR_STYLES, oneOf(TERM_CURSOR_STYLES, "block")),
  termCursorBlink: bool("appearance.termCursorBlink", true),
  railRowHeight: sizePref("web.rail.rowHeight", 32, 24, 44),
  railSort: choice("web.rail.sort", RAIL_SORTS, oneOf(RAIL_SORTS, "recent")),
  railGroup: choice("web.rail.group", RAIL_GROUPS, oneOf(RAIL_GROUPS, "project")),
  railViews: {
    kind: "custom",
    read: (s) => normalizeRailViews(s["web.rail.views"]),
    check: checkRailViews,
    write: ((v: WorkspaceViewsPref) => ({
      "web.rail.views": Object.keys(v).length === 0 ? undefined : v,
    })) as Shared["write"],
  },
  toast: bool("notifications.toast.enabled", true),
  sound: bool("notifications.sound.enabled", true),
  soundVolume: choice(SOUND_VOLUME_KEY, SOUND_VOLUME_STEPS, (raw) => normalizeSoundVolume(raw ?? DEFAULT_SOUND_VOLUME)),
  crossTask: bool("notifications.crossTask.enabled", true),
  finishedAlerts: bool(FINISHED_ALERTS_KEY, true),
  keyHints: bool(KEY_HINTS_ENABLED_KEY, true),
  editorKind: choice(EDITOR_KIND_KEY, EDITOR_KINDS, (raw) => normalizeEditorKind(raw ?? DEFAULT_EDITOR_KIND)),
  worktreeBase: {
    kind: "enum",
    choices: () => WORKTREE_KINDS,
    read: (s) => worktreeKind(s),
    write: ((kind: WorktreeBaseKind, s: StateSnapshot) => {
      const current = text(s[WORKTREE_BASE_KEY])
      const remember = worktreeKind(s) === "custom" && kind !== "custom" ? { [WORKTREE_BASE_CUSTOM_KEY]: current } : {}
      if (kind === "default") return { ...remember, [WORKTREE_BASE_KEY]: "" }
      if (kind === "nextToProject") return { ...remember, [WORKTREE_BASE_KEY]: PROJECT_SIBLING_BASE }
      const custom = worktreeCustomPath(s)
      if (!custom) throw new BridgeError("BAD_ARGS", "no custom worktree base is remembered; set one in the TUI")
      return { [WORKTREE_BASE_KEY]: custom }
    }) as Shared["write"],
  },
  worktreeCustom: {
    kind: "custom",
    read: (s) => worktreeCustomPath(s),
    check: checkWorktreeCustom,
    write: ((path: string, s: StateSnapshot) =>
      path
        ? { [WORKTREE_BASE_KEY]: path, [WORKTREE_BASE_CUSTOM_KEY]: path }
        : {
            [WORKTREE_BASE_CUSTOM_KEY]: undefined,
            ...(worktreeKind(s) === "custom" ? { [WORKTREE_BASE_KEY]: "" } : {}),
          }) as Shared["write"],
  },
  shell: {
    kind: "custom",
    read: (s) => text(s[SESSION_SHELL_KEY]),
    check: checkShell,
    write: ((path: string) => ({ [SESSION_SHELL_KEY]: path || undefined })) as Shared["write"],
  },
  scrollbackRows: {
    kind: "int",
    min: SCROLLBACK_ROWS_MIN,
    max: SCROLLBACK_ROWS_MAX,
    read: (s) => normalizeScrollbackRows(s[SCROLLBACK_ROWS_KEY] ?? DEFAULT_SCROLLBACK_ROWS),
    write: ((v: number) => ({ [SCROLLBACK_ROWS_KEY]: normalizeScrollbackRows(v) })) as Shared["write"],
  },
  termEngine: choice("web.terminal.engine", TERM_ENGINES, oneOf(TERM_ENGINES, "ghostty")),
  termEngineNoticeSeen: bool("hints.termEngine.seen", false),
  settingsStyle: choice("web.settings.style", SETTINGS_STYLES, oneOf(SETTINGS_STYLES, "window")),
  tabStrip: {
    kind: "enum",
    choices: () => TAB_STRIP_MODES,
    read: (s) => resolveTabStripMode(s[TAB_STRIP_MODE_KEY], s[TAB_STRIP_HIDE_SINGLE_KEY]),
    write: ((v: string) => ({ [TAB_STRIP_MODE_KEY]: v })) as Shared["write"],
  },
  usageShow: choice(USAGE_SHOW_KEY, USAGE_SHOWS, normalizeUsageShow),
  usageMaskNames: bool(USAGE_MASK_NAMES_KEY, false),
  prefixTap: choice(PREFIX_TAP_PRESENTATION_KEY, PREFIX_TAP_PRESENTATIONS, (raw) =>
    normalizePrefixTapPresentation(raw ?? DEFAULT_PREFIX_TAP_PRESENTATION),
  ),
  remoteProjects: bool("experimental.remoteProjects", false),
  autoStatus: bool(AUTO_STATUS_KEY, false),
  dispatcher: bool(DISPATCHER_KEY, false),
  updateChannel: choice(UPDATE_CHANNEL_KEY, RELEASE_CHANNELS, (raw) => normalizeReleaseChannel(raw) ?? channelOf()),
  updateNotify: bool(UPDATE_NOTIFY_KEY, true),
  permissionBypass: bool(PERMISSION_BYPASS_KEY, true),
}

export function prefInfo(state: StateSnapshot): {
  editorCustomSet: boolean
  worktreeCustomPath: string
  shells: string[]
  shellDefault: string
} {
  return {
    editorCustomSet: text(state[EDITOR_CUSTOM_KEY]).length > 0,
    worktreeCustomPath: worktreeCustomPath(state),
    shells: installedShells(),
    shellDefault: resolveSessionShell({ configured: "" }),
  }
}

export function checkPrefValue(
  name: string,
  def: PrefDef,
  value: unknown,
  themes: readonly InstalledTheme[],
): PrefValue {
  const bad = (why: string): never => {
    throw new BridgeError("BAD_ARGS", `${name} ${why}`)
  }
  if (def.kind === "bool") return typeof value === "boolean" ? value : bad("must be a boolean")
  if (def.kind === "int") {
    if (typeof value !== "number" || !Number.isInteger(value)) return bad("must be an integer")
    return value < def.min || value > def.max ? bad(`must be ${def.min}–${def.max}`) : value
  }
  if (def.kind === "custom") return def.check(name, value)
  const choices = def.choices(themes)
  if ((typeof value === "string" || typeof value === "number") && choices.includes(value)) return value
  return bad(`must be one of ${choices.join("|")}`)
}
