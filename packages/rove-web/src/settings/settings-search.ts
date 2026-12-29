import { editableBindings } from "@sma1lboy/rove-client/keys/editable-bindings.ts"
import { type SettingsSearchEntry, filterSettingsEntries } from "@sma1lboy/rove-client/settings/search.ts"
import { hasDesktopBrowser } from "../browser/desktop-browser.ts"
import { t } from "../i18n/index.ts"
import { actionDesc, categoryName } from "../keys/keymap-text.ts"
import type { PageId } from "../ui.ts"
import { hasIosWidgets } from "../widgets/widget-feed.ts"
import { ts } from "./settings-copy.ts"
import { sectionLabel } from "./settings-label.ts"
import type { SettingsSection } from "./settings-sections.ts"

export { sectionLabel }
export type WebSettingHit = SettingsSearchEntry<SettingsSection> & { readonly page?: PageId }

const TERMINAL_ONLY: ReadonlySet<string> = new Set(["app.quit", "view.redraw"])

export interface SearchEngineItem {
  readonly id: string
  readonly name: string
}

function item(
  section: SettingsSection,
  id: string,
  label: string,
  opts?: { groupLabel?: string; hint?: string; keywords?: readonly string[] },
): WebSettingHit {
  return {
    id,
    section,
    sectionLabel: sectionLabel(section),
    groupLabel: opts?.groupLabel,
    label,
    hint: opts?.hint,
    keywords: opts?.keywords,
  }
}

function generalSettings(narrow: boolean): WebSettingHit[] {
  const gGeneralIface = t("settings.general.groupInterface")
  const gGeneralFiles = t("settings.general.groupFiles")
  const gGeneralTerm = t("settings.general.groupTerminal")
  return [
    item("general", "general.language", ts("general.language"), {
      groupLabel: gGeneralIface,
      keywords: ["language", "locale", "english", "chinese", "中文", "语言"],
    }),
    item("general", "general.tabStrip", t("settings.general.tabStrip"), {
      groupLabel: gGeneralIface,
      keywords: ["tab", "tab strip", "tabs", "标签栏"],
    }),
    ...(narrow
      ? [
          item("general", "general.phoneChatFirst", t("settings.general.phoneChatFirst"), {
            groupLabel: gGeneralIface,
            hint: t("settings.general.phoneChatFirstNote"),
            keywords: ["chat", "terminal", "phone", "open", "对话", "聊天", "终端", "手机"],
          }),
        ]
      : []),
    item("general", "general.worktree", ts("general.worktree"), {
      groupLabel: gGeneralFiles,
      hint: ts("general.worktreeHint"),
      keywords: ["worktree", "git", "directory", "folder", "location", "path", "工作树"],
    }),
    item("general", "general.worktreeCustom", t("settings.general.worktreeCustom"), {
      groupLabel: gGeneralFiles,
      hint: t("settings.general.worktreeCustomNote"),
      keywords: ["worktree", "path", "folder", "directory", "custom", "location", "路径", "文件夹", "工作树"],
    }),
    item("general", "general.shell", t("settings.general.shell"), {
      groupLabel: gGeneralTerm,
      hint: t("settings.general.shellNote"),
      keywords: ["shell", "zsh", "bash", "fish", "terminal", "program", "path", "终端", "默认 shell"],
    }),
    item("general", "general.scrollback", t("settings.general.scrollback"), {
      groupLabel: gGeneralTerm,
      hint: ts("general.scrollbackRowHint"),
      keywords: ["scrollback", "terminal", "buffer", "history", "rows", "lines", "回滚"],
    }),
    item("general", "general.termEngine", t("settings.general.termEngine"), {
      groupLabel: gGeneralTerm,
      hint: t("settings.general.termEngineNote"),
      keywords: ["terminal", "renderer", "engine", "ghostty", "xterm", "wasm", "worker", "终端", "渲染器"],
    }),
    ...(narrow
      ? [
          item("general", "general.coverEngineInput", t("settings.general.coverEngineInput"), {
            groupLabel: gGeneralTerm,
            hint: t("settings.general.coverEngineInputNote"),
            keywords: ["input", "composer", "keyboard", "phone", "输入框", "输入栏", "手机"],
          }),
        ]
      : []),
  ]
}

function appearanceFontSettings(): WebSettingHit[] {
  const gAppFonts = t("settings.appearance.groupFonts")
  return [
    item("appearance", "appearance.monoFont", t("settings.appearance.monoFont"), {
      groupLabel: gAppFonts,
      hint: t("settings.appearance.monoFontNote"),
      keywords: ["font", "monospace", "terminal", "code", "nerd font", "cjk", "family", "字体", "等宽", "终端"],
    }),
    item("appearance", "appearance.uiFont", t("settings.appearance.uiFont"), {
      groupLabel: gAppFonts,
      hint: t("settings.appearance.uiFontNote"),
      keywords: ["font", "ui", "sans", "interface", "text", "family", "字体", "界面", "无衬线"],
    }),
    item("appearance", "appearance.termFontSize", t("settings.appearance.termFontSize"), {
      groupLabel: gAppFonts,
      hint: t("settings.appearance.termFontSizeNote"),
      keywords: ["font size", "terminal", "shell", "text size", "zoom", "字号", "字体大小", "终端"],
    }),
    item("appearance", "appearance.termFontWeight", t("settings.appearance.termFontWeight"), {
      groupLabel: gAppFonts,
      keywords: ["font weight", "bold", "medium", "terminal", "字重", "粗细", "终端"],
    }),
    item("appearance", "appearance.termLineHeight", t("settings.appearance.termLineHeight"), {
      groupLabel: gAppFonts,
      hint: t("settings.appearance.termLineHeightNote"),
      keywords: ["line height", "line spacing", "terminal", "行高", "行距", "终端"],
    }),
    item("appearance", "appearance.termLetterSpacing", t("settings.appearance.termLetterSpacing"), {
      groupLabel: gAppFonts,
      keywords: ["letter spacing", "tracking", "terminal", "字间距", "字距", "终端"],
    }),
    item("appearance", "appearance.fontLigatures", t("settings.appearance.fontLigatures"), {
      groupLabel: gAppFonts,
      hint: t("settings.appearance.fontLigaturesNote"),
      keywords: ["ligatures", "fira code", "arrows", "font", "连字", "合字"],
    }),
    item("appearance", "appearance.termCursorStyle", t("settings.appearance.termCursorStyle"), {
      groupLabel: gAppFonts,
      keywords: ["cursor", "caret", "block", "bar", "underline", "terminal", "光标", "终端"],
    }),
    item("appearance", "appearance.termCursorBlink", t("settings.appearance.termCursorBlink"), {
      groupLabel: gAppFonts,
      keywords: ["cursor", "blink", "caret", "terminal", "光标", "闪烁", "终端"],
    }),
    item("appearance", "appearance.uiFontSize", t("settings.appearance.uiFontSize"), {
      groupLabel: gAppFonts,
      hint: t("settings.appearance.uiFontSizeNote"),
      keywords: ["font size", "ui", "interface", "sidebar", "text size", "zoom", "字号", "字体大小", "界面", "侧栏"],
    }),
  ]
}

function appearanceSettings(): WebSettingHit[] {
  const gAppColours = t("settings.appearance.groupColours")
  const gAppTasks = t("settings.appearance.groupTasks")
  return [
    item("appearance", "appearance.theme", ts("general.theme"), {
      hint: t("prefs.themePreviewHint"),
      keywords: [
        "theme",
        "light",
        "dark",
        "palette",
        "color",
        "package",
        "ghostty",
        "kitty",
        "wezterm",
        "主题",
        "浅色",
        "深色",
        "配色",
      ],
    }),
    item("appearance", "appearance.themeMode", ts("general.themeMode"), {
      keywords: ["dark", "light", "auto", "mode", "theme mode", "深色", "浅色", "明暗"],
    }),
    ...appearanceFontSettings(),
    item("appearance", "appearance.focusAccent", ts("general.focusAccent"), {
      groupLabel: gAppColours,
      hint: ts("general.focusAccentHint"),
      keywords: ["focus", "accent", "color", "primary", "highlight", "强调色"],
    }),
    item("appearance", "appearance.taskColors", ts("general.taskColors"), {
      groupLabel: gAppColours,
      hint: t("settings.appearance.taskColorsNote"),
      keywords: ["task colors", "hue", "border", "任务配色"],
    }),
    item("appearance", "appearance.colorblind", ts("general.colorblind"), {
      groupLabel: gAppColours,
      hint: t("settings.appearance.colorblindNote"),
      keywords: ["colorblind", "diff", "accessibility", "a11y", "色盲"],
    }),
    item("appearance", "appearance.railRowHeight", t("settings.appearance.railRowHeight"), {
      groupLabel: gAppTasks,
      hint: t("settings.appearance.railRowHeightNote"),
      keywords: ["sidebar", "row height", "density", "compact", "spacing", "侧栏", "行高", "密度", "间距"],
    }),
    item("appearance", "appearance.runningTitle", ts("general.runningTitle"), {
      groupLabel: gAppTasks,
      keywords: ["running title", "shimmer", "still", "title", "流光"],
    }),
    item("appearance", "appearance.splitStyle", ts("general.splitStyle"), {
      groupLabel: gAppTasks,
      keywords: ["split", "panes", "divider", "box", "rail", "rule", "分屏"],
    }),
    item("appearance", "appearance.railFold", ts("general.railFold"), {
      groupLabel: gAppTasks,
      hint: ts("general.railFoldHint"),
      keywords: ["rail", "sidebar", "fold", "collapse", "glyphs", "initials", "折叠"],
    }),
    item("appearance", "appearance.railFoldShowsActive", t("settings.appearance.railFoldShowsActive"), {
      groupLabel: gAppTasks,
      hint: t("settings.appearance.railFoldShowsActiveNote"),
      keywords: ["sidebar", "collapse", "fold", "running", "active", "侧栏", "折叠", "正在跑"],
    }),
    item("appearance", "appearance.railGroup", t("settings.appearance.railGroup"), {
      groupLabel: gAppTasks,
      keywords: ["task list", "rail", "sidebar", "group", "project", "state", "任务列表"],
    }),
    item("appearance", "appearance.chatSidebar", t("settings.appearance.chatSidebar"), {
      groupLabel: gAppTasks,
      hint: t("settings.appearance.chatSidebarNote"),
      keywords: ["chat", "side", "column", "sidebar", "terminal", "对话", "聊天", "侧栏"],
    }),
    item("appearance", "appearance.settingsStyle", t("settings.appearance.settingsStyle"), {
      groupLabel: gAppTasks,
      keywords: ["settings", "window", "dialog", "float", "page", "full page", "设置", "浮窗", "整页"],
    }),
    item("appearance", "appearance.statusMark", t("settings.appearance.statusMark"), {
      groupLabel: gAppTasks,
      keywords: ["task status", "icon", "dots", "status mark", "engine icon", "任务状态"],
    }),
    item("appearance", "appearance.statusGlyph", t("settings.appearance.statusGlyph"), {
      groupLabel: gAppTasks,
      keywords: ["status", "dots", "moon", "orb", "sphere", "状态样式", "月亮"],
    }),
    item("appearance", "appearance.sessionWave", t("settings.appearance.sessionWave"), {
      groupLabel: gAppTasks,
      keywords: ["wave", "dither", "animation", "new session", "波纹", "动画"],
    }),
  ]
}

function browserAndNotificationSettings(): WebSettingHit[] {
  return [
    ...(hasDesktopBrowser()
      ? [
          item("browser", "browser.import", t("browserImport.groupSources"), {
            groupLabel: sectionLabel("browser"),
            hint: t("browserImport.groupSourcesHint"),
            keywords: [
              "browser",
              "cookie",
              "cookies",
              "import",
              "login",
              "session",
              "chrome",
              "arc",
              "brave",
              "edge",
              "firefox",
              "safari",
              "zen",
              "浏览器",
              "导入",
              "登录态",
            ],
          }),
          item("browser", "browser.clearCookies", t("browserImport.clearLabel"), {
            groupLabel: t("browserImport.groupData"),
            hint: t("browserImport.clearHint"),
            keywords: ["browser", "cookie", "clear", "logout", "sign out", "清除", "退出登录"],
          }),
        ]
      : []),
    ...(hasIosWidgets()
      ? [
          item("widgets", "widgets", sectionLabel("widgets"), {
            hint: t("settings.pages.widgets"),
            keywords: ["widget", "home screen", "lock screen", "iphone", "小组件", "主屏", "锁屏"],
          }),
        ]
      : []),
    item("notifications", "notifications.crossTask", t("settings.notifications.all"), {
      hint: t("settings.notifications.allHint"),
      keywords: ["notification", "alert", "mute", "off", "cross-session", "background", "通知", "提醒", "跨会话"],
    }),
    item("notifications", "notifications.finishedAlerts", t("settings.notifications.finished"), {
      hint: t("settings.notifications.finishedHint"),
      keywords: ["finished", "done", "turns", "approval", "alert", "完成", "提醒", "回合完成"],
    }),
    item("notifications", "notifications.toast", t("settings.notifications.popup"), {
      keywords: ["toast", "popup", "notification", "alert", "弹窗", "提醒"],
    }),
    item("notifications", "notifications.sound", t("settings.notifications.sound"), {
      hint: t("prefs.soundHint"),
      keywords: ["sound", "audio", "chime", "bell", "desktop notification", "声音", "提示音", "桌面通知"],
    }),
    item("notifications", "notifications.soundVolume", t("settings.notifications.volume"), {
      keywords: ["volume", "chime", "sound", "audio", "音量"],
    }),
    item("notifications", "notifications.push", t("prefs.push"), {
      hint: t("prefs.pushHint"),
      keywords: ["push", "web push", "closed", "notification", "推送"],
    }),
  ]
}

function keysAndEngineSettings(engines: readonly SearchEngineItem[]): WebSettingHit[] {
  const bindings = editableBindings()
    .filter((b) => !TERMINAL_ONLY.has(b.id))
    .map((b) => {
      const prefixKeys = b.prefixKeys ?? []
      return item("keys", `keys.binding:${b.id}`, actionDesc(b.id), {
        groupLabel: categoryName(b.category),
        hint: [...b.keys, ...prefixKeys.map((k) => `prefix ${k}`)].join(" / ") || undefined,
        keywords: ["keybinding", "shortcut", "hotkey", "chord", b.id, ...b.keys, ...prefixKeys],
      })
    })

  const engineEntries = engines.map((e) =>
    item("engines", `engines.item:${e.id}`, e.name, {
      groupLabel: ts("sections.engines"),
      keywords: ["engine", "agent", "default", e.id, e.name],
    }),
  )

  return [
    item("keys", "keys.tapPresentation", ts("keybindings.tapPresentation"), {
      hint: ts("keybindings.tapPresentationHint"),
      keywords: ["prefix tap", "guide", "badges", "command layer", "keybindings", "点按"],
    }),
    item("keys", "keys.prefix", ts("keybindings.prefixKey"), {
      hint: ts("keybindings.title"),
      keywords: ["prefix", "ctrl+a", "leader", "chord", "keybinding", "shortcut", "快捷键"],
    }),
    item("keys", "keys.configFile", ts("keybindings.configFile"), {
      hint: t("prefs.keysYaml"),
      keywords: ["keybindings.yaml", "yaml", "config file", "keybindings", "配置文件"],
    }),
    ...bindings,
    item("engines", "engines.list", ts("sections.engines"), {
      hint: ts("engines.hint"),
      keywords: ["engines", "agent", "default engine", "cli", "coding agent", "引擎"],
    }),
    ...engineEntries,
    item("engines", "engines.integrations", ts("engines.integrations.title"), {
      hint: ts("engines.integrations.hint"),
      keywords: ["hooks", "integrations", "install", "uninstall", "activity", "集成"],
    }),
    item("engines", "engines.skill", ts("engines.skill.title"), {
      hint: ts("engines.skill.hint"),
      keywords: ["skill", "agent skill", "install", "技能"],
    }),
    item("engines", "engines.permissionBypass", ts("engines.permissionBypass"), {
      groupLabel: ts("engines.permissionsTitle"),
      hint: ts("engines.permissionBypassHint"),
      keywords: ["permission", "bypass", "auto approve", "yolo", "权限"],
    }),
  ]
}

function voiceSettings(): WebSettingHit[] {
  return [
    item("voice", "voice.dictation", t("voice.setup.dictation"), {
      hint: t("settings.pages.voice"),
      keywords: ["voice", "dictation", "speech", "microphone", "whisper", "transcribe", "asr", "语音", "口述"],
    }),
    item("voice", "voice.thisBrowser", t("voice.browser.label"), {
      hint: t("settings.pages.voice"),
      keywords: ["browser", "this device", "touch", "microphone", "浏览器", "本机", "触屏"],
    }),
    item("voice", "voice.mic", t("voice.mic.label"), {
      hint: t("settings.pages.voice"),
      keywords: ["microphone", "mic", "input", "device", "headset", "麦克风", "输入", "设备"],
    }),
    item("voice", "voice.key", t("voice.key.label"), {
      hint: t("settings.pages.voice"),
      keywords: ["shortcut", "hotkey", "push to talk", "key", "快捷键", "按键"],
    }),
  ]
}

function aboutAndDevSettings(): WebSettingHit[] {
  const gAboutRove = t("settings.about.groupRove")
  const gAboutAccess = t("settings.about.access")
  const gAboutBrowser = t("settings.about.browser")
  const gDevExp = ts("dev.experimental")
  return [
    item("about", "about.daemon", t("settings.about.daemon"), {
      groupLabel: gAboutRove,
      hint: t("settings.pages.about"),
      keywords: ["daemon", "version", "computer", "host", "build", "守护进程", "版本"],
    }),
    item("about", "about.updateChannel", ts("general.updateChannelTitle"), {
      groupLabel: gAboutRove,
      hint: ts("general.updatesHint"),
      keywords: ["update", "channel", "stable", "next", "nightly", "release", "发布渠道", "更新"],
    }),
    item("about", "about.updateNotify", ts("general.updateNotify"), {
      groupLabel: gAboutRove,
      hint: ts("general.updateNotifyHint"),
      keywords: ["update", "notify", "version", "更新通知"],
    }),
    item("about", "about.updateCheck", ts("general.updates"), {
      groupLabel: gAboutRove,
      hint: ts("general.updateCheckHint"),
      keywords: ["check for updates", "update", "npm", "upgrade", "检查更新"],
    }),
    item("about", "about.signIn", t("settings.about.signIn"), {
      groupLabel: gAboutAccess,
      keywords: ["sign in", "login", "password", "token", "auth", "access", "security", "登录", "密码"],
    }),
    item("about", "about.direct", t("settings.about.direct"), {
      groupLabel: gAboutAccess,
      hint: t("settings.about.directHint"),
      keywords: ["direct", "lan", "local network", "tailscale", "vpn", "fast", "webrtc", "直连", "内网", "局域网"],
    }),
    item("about", "about.build", t("settings.about.build"), {
      groupLabel: gAboutBrowser,
      keywords: ["build", "version", "bundle", "reload", "refresh", "版本", "刷新"],
    }),
    item("about", "about.signOut", t("settings.about.signOut"), {
      groupLabel: gAboutBrowser,
      hint: t("settings.about.browserHint"),
      keywords: ["sign out", "logout", "token", "browser", "退出登录"],
    }),
    item("feedback", "feedback.form", ts("sections.feedback"), {
      hint: t("settings.pages.feedback"),
      keywords: ["feedback", "bug", "idea", "question", "issue", "github", "report", "反馈"],
    }),
    item("dev", "dev.remoteProjects", ts("dev.remote"), {
      groupLabel: gDevExp,
      hint: ts("dev.remoteHint"),
      keywords: ["remote", "ssh", "experimental", "dev", "远程项目"],
    }),
    item("dev", "dev.dispatcher", ts("dev.dispatcher"), {
      groupLabel: gDevExp,
      hint: ts("dev.dispatcherHint"),
      keywords: ["dispatcher", "field notes", "note", "experimental", "dev", "现场笔记"],
    }),
    item("dev", "dev.restart", ts("dev.restart"), {
      hint: t("prefs.restartHint"),
      keywords: ["restart", "daemon", "backend", "dev", "重启"],
    }),
    item("dev", "dev.reset", ts("dev.reset"), {
      hint: t("prefs.resetHint"),
      keywords: ["reset", "wipe", "clear", "state.json", "tasks.json", "dev", "重置"],
    }),
  ]
}

function usagePage(): WebSettingHit {
  return {
    ...item("general", "usage.page", t("usage.title"), {
      hint: t("usage.found"),
      keywords: [
        "usage",
        "quota",
        "limit",
        "tokens",
        "cost",
        "spend",
        "billing",
        "用量",
        "额度",
        "费用",
        "花费",
        "账单",
      ],
    }),
    sectionLabel: t("usage.open"),
    page: "usage",
  }
}

export function buildWebSettingsCatalog(engines: readonly SearchEngineItem[] = [], narrow = false): WebSettingHit[] {
  return [
    ...generalSettings(narrow),
    ...appearanceSettings(),
    ...browserAndNotificationSettings(),
    ...keysAndEngineSettings(engines),
    ...voiceSettings(),
    ...aboutAndDevSettings(),
    usagePage(),
  ]
}

export function searchWebSettings(
  query: string,
  engines: readonly SearchEngineItem[] = [],
  narrow = false,
): WebSettingHit[] {
  return filterSettingsEntries(buildWebSettingsCatalog(engines, narrow), query) as WebSettingHit[]
}
