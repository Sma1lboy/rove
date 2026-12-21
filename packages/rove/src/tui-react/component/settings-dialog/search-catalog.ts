import { PREFIX_KEY_ID } from "@sma1lboy/rove-client/keys/chord-recorder.ts"
import { editableBindings } from "@sma1lboy/rove-client/keys/editable-bindings.ts"
import { APPEARANCE_SETTINGS, type AppearanceSetting } from "@sma1lboy/rove-client/settings/appearance.ts"
import {
  type ModRowsEntry,
  type SectionId,
  type SettingsRowsInput,
  engineRowId,
  keybindingRowId,
  languageRowId,
  modRowId,
  modSettingRowId,
  prefixTapPresentationRowId,
} from "@sma1lboy/rove-client/settings/model.ts"
import { type SettingsSearchEntry, filterSettingsEntries } from "@sma1lboy/rove-client/settings/search.ts"
import { AUTO_ROUTING_TIERS } from "@sma1lboy/rove-core/engine/routing/auto-routing.ts"
import { engineDisplayName } from "@sma1lboy/rove-core/engine/session/interactive-command.ts"
import { LOCALES } from "@sma1lboy/rove-core/i18n/catalog.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"

export type TuiSettingHit = SettingsSearchEntry<SectionId>

export type TuiTranslate = (key: string, params?: Record<string, string | number>) => string
export type TuiKeysTranslate = (ns: "category" | "desc", key: string) => string

export type TuiSearchCatalogInput = SettingsRowsInput & {
  engineName?: (vendor: VendorId) => string
}

const APPEARANCE_KEYWORDS: Record<AppearanceSetting, readonly string[]> = {
  themeLight: [
    "theme",
    "light",
    "palette",
    "color",
    "ghostty",
    "kitty",
    "alacritty",
    "wezterm",
    "主题",
    "浅色",
    "配色",
  ],
  themeDark: ["theme", "dark", "palette", "color", "ghostty", "kitty", "alacritty", "wezterm", "主题", "深色", "配色"],
  themeMode: ["dark", "light", "auto", "mode", "深色", "浅色", "明暗"],
  transparent: ["transparent", "background", "opacity", "透明"],
  focusAccent: ["focus", "accent", "color", "primary", "强调色"],
  splitStyle: ["split", "panes", "divider", "box", "rail", "rule", "分屏"],
  railFold: ["rail", "sidebar", "fold", "collapse", "glyphs", "initials", "折叠"],
  workingBorder: ["working border", "gradient", "flow", "still", "边框"],
  taskColors: ["session colors", "task colors", "hue", "border", "会话配色", "任务配色"],
  glyphSet: ["glyphs", "braille", "starburst", "ascii", "状态符号"],
  colorblind: ["colorblind", "diff", "accessibility", "a11y", "色盲"],
  runningTitle: ["running title", "shimmer", "still", "流光"],
}

const APPEARANCE_HINTS: Partial<Record<AppearanceSetting, string>> = {
  transparent: "settings.general.transparentHint",
  focusAccent: "settings.general.focusAccentHint",
  railFold: "settings.general.railFoldHint",
}

type MakeCatalogItem = (
  section: SectionId,
  id: string,
  label: string,
  opts?: { groupLabel?: string; hint?: string; keywords?: readonly string[] },
) => TuiSettingHit

function generalWorkspaceCatalogEntries(item: MakeCatalogItem, t: TuiTranslate): TuiSettingHit[] {
  const gUpdates = t("settings.general.updates")
  const gEditor = t("settings.general.editor")
  const gWorktree = t("settings.general.worktree")
  const gTerminal = t("settings.general.terminal")
  return [
    item("general", "update-channel", t("settings.general.updateChannelTitle"), {
      groupLabel: gUpdates,
      hint: t("settings.general.updateChannelHint"),
      keywords: ["update", "channel", "stable", "next", "nightly", "release", "发布渠道", "更新"],
    }),
    item("general", "update-notify", t("settings.general.updateNotify"), {
      groupLabel: gUpdates,
      hint: t("settings.general.updateNotifyHint"),
      keywords: ["update", "notify", "version", "更新通知"],
    }),
    item("general", "update-check", t("settings.general.updateCheckButton"), {
      groupLabel: gUpdates,
      hint: t("settings.general.updateCheckHint"),
      keywords: ["check for updates", "update", "npm", "upgrade", "检查更新"],
    }),
    item("general", "editor-kind", t("settings.general.editor"), {
      groupLabel: gEditor,
      hint: t("settings.general.editorRowHint"),
      keywords: ["editor", "nvim", "vim", "emacs", "nano", "visual", "file", "编辑器"],
    }),
    item("general", "editor-custom", `${t("settings.general.editor")} (custom)`, {
      groupLabel: gEditor,
      hint: t("settings.general.editorCustomTitle"),
      keywords: ["editor", "custom", "command", "自定义编辑器"],
    }),
    item("general", "worktree-base", t("settings.general.worktree"), {
      groupLabel: gWorktree,
      hint: t("settings.general.worktreeHint"),
      keywords: ["worktree", "location", "directory", "path", "git", "工作树"],
    }),
    item("general", "worktree-custom", `${t("settings.general.worktree")} (custom)`, {
      groupLabel: gWorktree,
      hint: t("settings.general.worktreeBaseHint"),
      keywords: ["worktree", "custom", "path", "$project_dir", "自定义工作树"],
    }),
    item("general", "scrollback-rows", t("settings.general.scrollbackTitle"), {
      groupLabel: gTerminal,
      hint: t("settings.general.scrollbackRowHint"),
      keywords: ["scrollback", "terminal", "buffer", "history", "rows", "lines", "回滚"],
    }),
    item("general", "tab-strip-hide-single", t("settings.general.tabStripRow", { mode: "" }).replace(/[:：]\s*$/, ""), {
      groupLabel: gTerminal,
      hint: t("settings.general.terminalHint"),
      keywords: ["tab", "tab strip", "tabs", "标签栏"],
    }),
    item("general", "sidebar-rows", t("settings.general.sidebarTitle"), {
      hint: t("settings.general.sidebarHint"),
      keywords: ["sidebar", "session rows", "two-line", "single-line", "compact", "density", "侧栏", "两行", "单行"],
    }),
    item("general", "sidebar-archive-on-last-tab-close", t("settings.general.archiveOnLastTabClose"), {
      groupLabel: t("settings.general.sidebarTitle"),
      hint: t("settings.general.archiveOnLastTabCloseHint"),
      keywords: ["sidebar", "archive", "close", "last tab", "ctrl+w", "侧栏", "归档", "关闭标签"],
    }),
    item("general", "usage-show", t("settings.general.usageShowTitle"), {
      hint: t("settings.general.usageShowHint"),
      keywords: ["usage", "quota", "percentage", "used", "left", "context", "用量"],
    }),
  ]
}

function generalCatalogEntries(item: MakeCatalogItem, t: TuiTranslate): TuiSettingHit[] {
  const gAppearance = t("settings.general.appearance")
  const gNotify = t("settings.general.notifications")
  const firstLocale = LOCALES[0]?.id ?? "en"

  return [
    item("general", languageRowId(firstLocale), t("settings.general.language"), {
      hint: t("settings.general.languageHint"),
      keywords: ["language", "locale", "english", "chinese", "中文", "语言"],
    }),
    ...APPEARANCE_SETTINGS.map((setting) =>
      item("general", `appearance:${setting}`, t(`settings.general.${setting}`), {
        groupLabel: gAppearance,
        hint: APPEARANCE_HINTS[setting] ? t(APPEARANCE_HINTS[setting]!) : undefined,
        keywords: APPEARANCE_KEYWORDS[setting],
      }),
    ),
    item("general", "toast", t("settings.general.toast"), {
      groupLabel: gNotify,
      hint: t("settings.general.toastHint"),
      keywords: ["toast", "popup", "notification", "alert", "通知", "弹窗"],
    }),
    item("general", "sound", t("settings.general.sound"), {
      groupLabel: gNotify,
      hint: t("settings.general.soundHint"),
      keywords: ["sound", "audio", "chime", "bell", "osc 9", "notification", "声音", "提示音"],
    }),
    item("general", "sound-volume", t("settings.general.soundVolume", { percent: "" }).replace(/\s*[—-]\s*%$/, ""), {
      groupLabel: gNotify,
      hint: t("settings.general.soundVolumeHint"),
      keywords: ["volume", "chime", "sound", "audio", "音量"],
    }),
    item("general", "cross-task", t("settings.general.crossTask"), {
      groupLabel: gNotify,
      hint: t("settings.general.crossTaskHint"),
      keywords: ["cross-session", "cross-task", "background", "notification", "跨会话", "跨任务"],
    }),
    item("general", "finished-alerts", t("settings.general.finishedAlerts"), {
      groupLabel: gNotify,
      hint: t("settings.general.finishedAlertsHint"),
      keywords: ["finished", "turns", "approval", "alert", "unread", "回合完成"],
    }),
    item("general", "key-hints", t("settings.general.keyHintsShow"), {
      groupLabel: t("settings.general.keyHints"),
      hint: t("settings.general.keyHintsHint"),
      keywords: ["keyboard", "hints", "shortcut", "status bar", "键盘提示"],
    }),
    ...generalWorkspaceCatalogEntries(item, t),
  ]
}

function engineAndRoutingCatalogEntries(
  input: TuiSearchCatalogInput,
  item: MakeCatalogItem,
  t: TuiTranslate,
): TuiSettingHit[] {
  const gClassifier = t("settings.autoRouting.classifierTitle")
  const engineLabel = (v: VendorId) => input.engineName?.(v) ?? engineDisplayName(v)
  return [
    ...input.engineList.map((vendor) =>
      item("engines", engineRowId(vendor), engineLabel(vendor), {
        hint: t("settings.engines.hint"),
        keywords: ["engine", "agent", "default", "command", vendor, engineLabel(vendor), "引擎"],
      }),
    ),
    item("engines", "add-engine", t("settings.engines.addEngine"), {
      keywords: ["add engine", "custom engine", "cli", "agent", "添加引擎"],
    }),
    item("engines", "install-hooks", t("settings.engines.integrations.title"), {
      hint: t("settings.engines.integrations.hint"),
      keywords: ["hooks", "integrations", "install", "activity", "集成"],
    }),
    item("engines", "uninstall-hooks", `${t("settings.engines.integrations.title")} (remove)`, {
      hint: t("settings.engines.integrations.hint"),
      keywords: ["hooks", "uninstall", "remove", "integrations", "移除"],
    }),
    item("engines", "install-skill", t("settings.engines.skill.title"), {
      hint: t("settings.engines.skill.hint"),
      keywords: ["skill", "agent skill", "install", "技能"],
    }),
    item("engines", "permission-bypass", t("settings.engines.permissionBypass"), {
      groupLabel: t("settings.engines.permissionsTitle"),
      hint: t("settings.engines.permissionBypassHint"),
      keywords: ["permission", "bypass", "yolo", "auto approve", "权限"],
    }),
    ...AUTO_ROUTING_TIERS.map((tier) =>
      item("autoRouting", `auto-routing:${tier}`, t(`tasks.tier.${tier}`), {
        hint: t(`tasks.tierDesc.${tier}`),
        keywords: ["auto routing", "tier", "model", "effort", tier, "自动路由", "档位"],
      }),
    ),
    item("autoRouting", "auto-routing-classifier", t("settings.autoRouting.classifierLabel"), {
      groupLabel: gClassifier,
      hint: t("settings.autoRouting.classifierHint"),
      keywords: ["classifier", "jev", "custom", "auto routing", "分类器"],
    }),
    item("autoRouting", "auto-routing-endpoint", t("settings.autoRouting.endpointLabel"), {
      groupLabel: gClassifier,
      keywords: ["endpoint", "url", "classifier", "端点"],
    }),
    item("autoRouting", "auto-routing-threshold", t("settings.autoRouting.thresholdLabel"), {
      groupLabel: gClassifier,
      hint: t("settings.autoRouting.thresholdHint"),
      keywords: ["threshold", "confidence", "classifier", "阈值"],
    }),
    item("autoRouting", "auto-routing-key", t("settings.autoRouting.keyLabel"), {
      groupLabel: gClassifier,
      keywords: ["api key", "secret", "classifier", "密钥"],
    }),
  ]
}

function devCatalogEntries(input: TuiSearchCatalogInput, item: MakeCatalogItem, t: TuiTranslate): TuiSettingHit[] {
  const gDevExp = t("settings.dev.experimental")
  return [
    item("dev", "dev-reset", t("settings.dev.reset"), {
      hint: t("settings.dev.resetHint"),
      keywords: ["reset", "wipe", "clear", "state.json", "tasks.json", "dev", "重置"],
    }),
    ...(input.hasDaemon
      ? [
          item("dev", "dev-restart", t("settings.dev.restart"), {
            hint: t("settings.dev.restartHint"),
            keywords: ["restart", "daemon", "backend", "dev", "重启"],
          }),
        ]
      : []),
    item("dev", "dev-reload", t("settings.dev.reload"), {
      hint: t("settings.dev.reloadHint"),
      keywords: ["reload", "state.json", "config", "dev", "重新加载"],
    }),
    item("dev", "remote-projects", t("settings.dev.remote"), {
      groupLabel: gDevExp,
      hint: t("settings.dev.remoteHint"),
      keywords: ["remote", "ssh", "experimental", "dev", "远程工作区", "远程项目"],
    }),
    item("dev", "auto-status", t("settings.dev.autoStatus"), {
      groupLabel: gDevExp,
      hint: t("settings.dev.autoStatusHint"),
      keywords: ["auto status", "in_progress", "in_review", "experimental", "dev", "自动状态"],
    }),
    item("dev", "dispatcher", t("settings.dev.dispatcher"), {
      groupLabel: gDevExp,
      hint: t("settings.dev.dispatcherHint"),
      keywords: ["dispatcher", "field notes", "note", "experimental", "dev", "现场笔记"],
    }),
  ]
}

export function buildTuiSettingsCatalog(
  input: TuiSearchCatalogInput,
  t: TuiTranslate,
  tKeys: TuiKeysTranslate,
): TuiSettingHit[] {
  const sectionName = (section: SectionId) => t(`settings.sections.${section}`)
  const item: MakeCatalogItem = (section, id, label, opts) => ({
    id,
    section,
    sectionLabel: sectionName(section),
    groupLabel: opts?.groupLabel,
    label,
    hint: opts?.hint,
    keywords: opts?.keywords,
  })

  const modEntries: TuiSettingHit[] =
    input.mods.length > 0
      ? input.mods.flatMap((mod: ModRowsEntry) => [
          item("mods", modRowId(mod.id), mod.id, {
            keywords: ["mod", "extension", mod.id, "模组"],
          }),
          ...mod.settingKeys.map((key) =>
            item("mods", modSettingRowId(mod.id, key), `${mod.id}: ${key}`, {
              groupLabel: mod.id,
              keywords: ["mod", "setting", mod.id, key, "模组"],
            }),
          ),
        ])
      : [
          item("mods", "", sectionName("mods"), {
            hint: t("settings.mods.hint"),
            keywords: ["mods", "extensions", "mods", "模组"],
          }),
        ]

  const marketplaceEntries: TuiSettingHit[] = [
    item("marketplace", "", sectionName("marketplace"), {
      hint: t("settings.marketplace.hint"),
      keywords: ["marketplace", "install", "mod", "store", "模组市场"],
    }),
    ...input.marketplace.map((ref) =>
      item("marketplace", `market:${ref}`, ref, {
        keywords: ["marketplace", "install", "mod", ref],
      }),
    ),
  ]

  return [
    ...generalCatalogEntries(item, t),
    item("keys", prefixTapPresentationRowId("local"), t("settings.keybindings.tapPresentation"), {
      hint: t("settings.keybindings.tapPresentationHint"),
      keywords: ["prefix tap", "guide", "badges", "command layer", "点按"],
    }),
    item("keys", keybindingRowId(PREFIX_KEY_ID), t("settings.keybindings.prefixKey"), {
      hint: t("settings.keybindings.hint"),
      keywords: ["prefix", "ctrl+a", "leader", "chord", "keybinding", "shortcut", "快捷键"],
    }),
    ...editableBindings().map((b) => {
      const prefixKeys = b.prefixKeys ?? []
      return item("keys", keybindingRowId(b.id), tKeys("desc", b.id), {
        groupLabel: tKeys("category", b.category),
        hint: [...b.keys, ...prefixKeys.map((k) => `prefix ${k}`)].join(" / ") || undefined,
        keywords: ["keybinding", "shortcut", "hotkey", "chord", b.id, ...b.keys, ...prefixKeys],
      })
    }),
    ...engineAndRoutingCatalogEntries(input, item, t),
    ...modEntries,
    ...marketplaceEntries,
    item("feedback", "feedback-title", t("settings.feedback.title"), {
      hint: t("settings.feedback.hint"),
      keywords: ["feedback", "bug", "idea", "question", "issue", "github", "report", "反馈"],
    }),
    ...devCatalogEntries(input, item, t),
  ]
}

export function searchTuiSettings(
  query: string,
  input: TuiSearchCatalogInput,
  t: TuiTranslate,
  tKeys: TuiKeysTranslate,
): TuiSettingHit[] {
  return filterSettingsEntries(buildTuiSettingsCatalog(input, t, tKeys), query)
}
