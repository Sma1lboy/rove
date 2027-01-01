import { accessSync, constants as fsConstants, mkdirSync } from "node:fs"
import {
  PREFIX_TAP_PRESENTATION_KEY,
  type PrefixTapPresentation,
  normalizePrefixTapPresentation,
} from "@sma1lboy/rove-client/keys/prefix-tap-presentation.ts"
import {
  DEFAULT_EDITOR_KIND,
  EDITOR_CUSTOM_KEY,
  EDITOR_KINDS,
  EDITOR_KIND_KEY,
  type EditorKind,
  normalizeEditorKind,
} from "@sma1lboy/rove-core/lib/pure/editor-prefs.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { FINISHED_ALERTS_KEY } from "@sma1lboy/rove-core/lib/pure/notify-state.ts"
import { RELEASE_CHANNELS, type ReleaseChannel } from "@sma1lboy/rove-core/release-channels.ts"
import {
  COLORBLIND_KEY,
  type ColorblindMode,
  DEFAULT_COLORBLIND,
  normalizeColorblind,
} from "@sma1lboy/rove-core/state/prefs/colorblind.ts"
import { DISPATCHER_KEY } from "@sma1lboy/rove-core/state/prefs/dispatcher.ts"
import {
  DEFAULT_GLYPH_SET,
  GLYPH_SET_KEY,
  type GlyphSetName,
  normalizeGlyphSet,
} from "@sma1lboy/rove-core/state/prefs/glyph-set.ts"
import {
  DEFAULT_RUNNING_TITLE,
  RUNNING_TITLE_KEY,
  type RunningTitle,
  normalizeRunningTitle,
} from "@sma1lboy/rove-core/state/prefs/running-title.ts"
import {
  DEFAULT_SCROLLBACK_ROWS,
  SCROLLBACK_ROWS_KEY,
  normalizeScrollbackRows,
} from "@sma1lboy/rove-core/state/prefs/scrollback.ts"
import {
  DEFAULT_SOUND_VOLUME,
  SOUND_VOLUME_KEY,
  nextSoundVolume,
  normalizeSoundVolume,
} from "@sma1lboy/rove-core/state/prefs/sound-volume.ts"
import { SPLIT_STYLE_KEY, type SplitStyle, normalizeSplitStyle } from "@sma1lboy/rove-core/state/prefs/split-style.ts"
import {
  TAB_STRIP_HIDE_SINGLE_KEY,
  TAB_STRIP_MODES,
  TAB_STRIP_MODE_KEY,
  type TabStripMode,
  resolveTabStripMode,
} from "@sma1lboy/rove-core/state/prefs/tab-strip.ts"
import {
  DEFAULT_TASK_COLORS,
  TASK_COLORS_KEY,
  type TaskColors,
  normalizeTaskColors,
} from "@sma1lboy/rove-core/state/prefs/task-colors.ts"
import {
  UPDATE_CHANNEL_KEY,
  UPDATE_NOTIFY_KEY,
  normalizeReleaseChannel,
  updateNotifyEnabled,
} from "@sma1lboy/rove-core/state/prefs/update-channel.ts"
import {
  USAGE_SHOWS,
  USAGE_SHOW_KEY,
  type UsageShow,
  normalizeUsageShow,
} from "@sma1lboy/rove-core/state/prefs/usage-show.ts"
import {
  DEFAULT_WORKING_BORDER,
  WORKING_BORDER_KEY,
  type WorkingBorder,
  normalizeWorkingBorder,
} from "@sma1lboy/rove-core/state/prefs/working-border.ts"
import {
  PROJECT_DIR_TOKEN,
  PROJECT_SIBLING_BASE,
  WORKTREE_BASE_CUSTOM_KEY,
  WORKTREE_BASE_KEY,
  type WorktreeBaseKind,
  hasProjectDirToken,
  normalizeWorktreeBase,
  worktreeBaseKindOf,
} from "@sma1lboy/rove-core/state/repos/worktree-base.ts"
import {
  ARCHIVE_ON_LAST_TAB_CLOSE_KEY,
  isArchiveOnLastTabClose,
} from "@sma1lboy/rove-core/state/sidebar/sidebar-archive.ts"
import { RAIL_FOLD_STYLE_KEY } from "@sma1lboy/rove-core/state/sidebar/sidebar-collapsed.ts"
import {
  SIDEBAR_ROWS_KEY,
  type SidebarRowStyle,
  normalizeSidebarRows,
} from "@sma1lboy/rove-core/state/sidebar/sidebar-rows.ts"
import { channelOf } from "@sma1lboy/rove-core/version.ts"
import { AUTO_CONTINUE_KEY } from "@sma1lboy/rove-daemon/daemon/contracts/attention-contracts.ts"
import type { KVContext } from "../../context/kv"
import { useT } from "../../i18n"
import {
  COLLAPSED_RAIL_STYLES,
  type CollapsedRailStyle,
  DEFAULT_COLLAPSED_RAIL_STYLE,
} from "../../panes/sidebar/collapsed-rail"
import type { DialogContext } from "../../ui/dialog"
import { DialogConfirm } from "../../ui/dialog-confirm"
import { RenameTaskDialog } from "../rename-task-dialog"

function notificationPrefs(kv: KVContext) {
  function toastEnabled(): boolean {
    return (kv.get("notifications.toast.enabled", true) as boolean) !== false
  }
  function soundEnabled(): boolean {
    return (kv.get("notifications.sound.enabled", true) as boolean) !== false
  }
  function soundVolume(): number {
    return normalizeSoundVolume(kv.get(SOUND_VOLUME_KEY, DEFAULT_SOUND_VOLUME))
  }
  function crossTaskEnabled(): boolean {
    return (kv.get("notifications.crossTask.enabled", true) as boolean) !== false
  }
  function finishedAlertsEnabled(): boolean {
    return (kv.get(FINISHED_ALERTS_KEY, true) as boolean) !== false
  }
  function autoContinueEnabled(): boolean {
    return (kv.get(AUTO_CONTINUE_KEY, true) as boolean) !== false
  }
  return {
    autoContinueEnabled,
    toggleAutoContinue: () => kv.set(AUTO_CONTINUE_KEY, !autoContinueEnabled()),
    toastEnabled,
    toggleToast: () => kv.set("notifications.toast.enabled", !toastEnabled()),
    soundEnabled,
    toggleSound: () => kv.set("notifications.sound.enabled", !soundEnabled()),
    soundVolume,
    cycleSoundVolume: () => kv.set(SOUND_VOLUME_KEY, nextSoundVolume(soundVolume())),
    crossTaskEnabled,
    toggleCrossTask: () => kv.set("notifications.crossTask.enabled", !crossTaskEnabled()),
    finishedAlertsEnabled,
    toggleFinishedAlerts: () => kv.set(FINISHED_ALERTS_KEY, !finishedAlertsEnabled()),
  }
}

function appearanceAndChromePrefs(kv: KVContext) {
  function updateChannel(): ReleaseChannel {
    return normalizeReleaseChannel(kv.get(UPDATE_CHANNEL_KEY)) ?? channelOf()
  }
  function updateNotify(): boolean {
    return updateNotifyEnabled(kv.get(UPDATE_NOTIFY_KEY))
  }
  function tabStripMode(): TabStripMode {
    return resolveTabStripMode(kv.get(TAB_STRIP_MODE_KEY, undefined), kv.get(TAB_STRIP_HIDE_SINGLE_KEY, undefined))
  }
  function sidebarRows(): SidebarRowStyle {
    return normalizeSidebarRows(kv.get(SIDEBAR_ROWS_KEY, undefined))
  }
  function archiveOnLastTabClose(): boolean {
    return isArchiveOnLastTabClose(kv.get(ARCHIVE_ON_LAST_TAB_CLOSE_KEY, false))
  }
  function usageShow(): UsageShow {
    return normalizeUsageShow(kv.get(USAGE_SHOW_KEY, undefined))
  }
  function remoteProjectsEnabled(): boolean {
    return kv.get("experimental.remoteProjects", false) === true
  }
  function dispatcherOn(): boolean {
    return kv.get(DISPATCHER_KEY, false) === true
  }
  function railFoldStyle(): CollapsedRailStyle {
    const raw = kv.get(RAIL_FOLD_STYLE_KEY, DEFAULT_COLLAPSED_RAIL_STYLE)
    return COLLAPSED_RAIL_STYLES.includes(raw as CollapsedRailStyle)
      ? (raw as CollapsedRailStyle)
      : DEFAULT_COLLAPSED_RAIL_STYLE
  }
  return {
    prefixTapPresentation: (): PrefixTapPresentation =>
      normalizePrefixTapPresentation(kv.get(PREFIX_TAP_PRESENTATION_KEY)),
    selectPrefixTapPresentation: (next: PrefixTapPresentation) => kv.set(PREFIX_TAP_PRESENTATION_KEY, next),
    splitStyle: (): SplitStyle => normalizeSplitStyle(kv.get(SPLIT_STYLE_KEY)),
    selectSplitStyle: (style: SplitStyle) => kv.set(SPLIT_STYLE_KEY, style),
    updateChannel,
    cycleUpdateChannel: () => {
      const at = RELEASE_CHANNELS.indexOf(updateChannel())
      kv.set(UPDATE_CHANNEL_KEY, RELEASE_CHANNELS[(at + 1) % RELEASE_CHANNELS.length])
    },
    updateNotify,
    toggleUpdateNotify: () => kv.set(UPDATE_NOTIFY_KEY, !updateNotify()),
    tabStripMode,
    cycleTabStripMode: () => {
      const next = TAB_STRIP_MODES[(TAB_STRIP_MODES.indexOf(tabStripMode()) + 1) % TAB_STRIP_MODES.length]
      kv.set(TAB_STRIP_MODE_KEY, next)
    },
    sidebarRows,
    cycleSidebarRows: () => kv.set(SIDEBAR_ROWS_KEY, sidebarRows() === "twoLine" ? "single" : "twoLine"),
    archiveOnLastTabClose,
    toggleArchiveOnLastTabClose: () => kv.set(ARCHIVE_ON_LAST_TAB_CLOSE_KEY, !archiveOnLastTabClose()),
    usageShow,
    cycleUsageShow: () =>
      kv.set(USAGE_SHOW_KEY, USAGE_SHOWS[(USAGE_SHOWS.indexOf(usageShow()) + 1) % USAGE_SHOWS.length]),
    remoteProjectsEnabled,
    toggleRemoteProjects: () => kv.set("experimental.remoteProjects", !remoteProjectsEnabled()),
    dispatcherOn,
    toggleDispatcher: () => kv.set(DISPATCHER_KEY, !dispatcherOn()),
    railFoldStyle,
    selectRailFoldStyle: (style: CollapsedRailStyle) => kv.set(RAIL_FOLD_STYLE_KEY, style),
    workingBorder: (): WorkingBorder => normalizeWorkingBorder(kv.get(WORKING_BORDER_KEY, DEFAULT_WORKING_BORDER)),
    selectWorkingBorder: (style: WorkingBorder) => kv.set(WORKING_BORDER_KEY, style),
    taskColors: (): TaskColors => normalizeTaskColors(kv.get(TASK_COLORS_KEY, DEFAULT_TASK_COLORS)),
    selectTaskColors: (value: TaskColors) => kv.set(TASK_COLORS_KEY, value),
    glyphSet: (): GlyphSetName => normalizeGlyphSet(kv.get(GLYPH_SET_KEY, DEFAULT_GLYPH_SET)),
    selectGlyphSet: (name: GlyphSetName) => kv.set(GLYPH_SET_KEY, name),
    colorblind: (): ColorblindMode => normalizeColorblind(kv.get(COLORBLIND_KEY, DEFAULT_COLORBLIND)),
    selectColorblind: (mode: ColorblindMode) => kv.set(COLORBLIND_KEY, mode),
    runningTitle: (): RunningTitle => normalizeRunningTitle(kv.get(RUNNING_TITLE_KEY, DEFAULT_RUNNING_TITLE)),
    selectRunningTitle: (style: RunningTitle) => kv.set(RUNNING_TITLE_KEY, style),
  }
}

function editorAndScrollbackPrefs(kv: KVContext, dialog: DialogContext, t: ReturnType<typeof useT>) {
  function editorKind(): EditorKind {
    return normalizeEditorKind(kv.get(EDITOR_KIND_KEY, DEFAULT_EDITOR_KIND))
  }
  function editorCustomCommand(): string {
    const v = kv.get(EDITOR_CUSTOM_KEY, "")
    return typeof v === "string" ? v : ""
  }
  async function editEditorCustom(): Promise<void> {
    const next = await RenameTaskDialog.show(dialog, editorCustomCommand(), {
      dialogTitle: t("settings.general.editorCustomTitle"),
      fieldLabel: t("settings.field.command"),
      submitLabel: t("settings.action.save"),
      allowEmpty: true,
    })
    if (next === undefined) return
    const cmd = next.trim()
    kv.set(EDITOR_CUSTOM_KEY, cmd)
    if (cmd) kv.set(EDITOR_KIND_KEY, "custom")
  }
  function scrollbackRows(): number {
    return normalizeScrollbackRows(kv.get(SCROLLBACK_ROWS_KEY, DEFAULT_SCROLLBACK_ROWS))
  }
  async function editScrollbackRows(): Promise<void> {
    const next = await RenameTaskDialog.show(dialog, String(scrollbackRows()), {
      dialogTitle: t("settings.general.scrollbackTitle"),
      fieldLabel: t("settings.general.scrollbackField"),
      submitLabel: t("settings.action.save"),
      placeholder: String(DEFAULT_SCROLLBACK_ROWS),
    })
    if (next === undefined) return
    const n = Number.parseInt(next.trim(), 10)
    if (!Number.isFinite(n)) {
      await DialogConfirm.show(
        dialog,
        t("settings.general.scrollbackInvalidTitle"),
        t("settings.general.scrollbackInvalidBody"),
        "cancel",
      )
      return
    }
    kv.set(SCROLLBACK_ROWS_KEY, normalizeScrollbackRows(n))
  }
  return {
    editorKind,
    editorKindLabel: (): string => {
      const kind = editorKind()
      if (kind === "auto") return t("settings.general.editorKindAuto")
      if (kind === "custom") return t("settings.general.worktreeKindCustom")
      return kind
    },
    cycleEditorKind: () => {
      const i = EDITOR_KINDS.indexOf(editorKind())
      const next = EDITOR_KINDS[(i + 1) % EDITOR_KINDS.length]
      if (next) kv.set(EDITOR_KIND_KEY, next)
    },
    editorCustomCommand,
    editEditorCustom,
    scrollbackRows,
    editScrollbackRows,
  }
}

function worktreePrefs(kv: KVContext, dialog: DialogContext, t: ReturnType<typeof useT>) {
  function worktreeBasePath(): string {
    const v = kv.get(WORKTREE_BASE_KEY, "")
    return typeof v === "string" ? v : ""
  }
  const worktreeKind = (): WorktreeBaseKind => worktreeBaseKindOf(worktreeBasePath())
  function worktreeKindLabel(): string {
    const kind = worktreeKind()
    if (kind === "default") return t("settings.general.worktreeKindDefault")
    if (kind === "nextToProject") return t("settings.general.worktreeKindNext")
    return t("settings.general.worktreeKindCustom")
  }
  function worktreeCustomPath(): string {
    const v = kv.get(WORKTREE_BASE_CUSTOM_KEY, "")
    const remembered = typeof v === "string" ? v.trim() : ""
    return remembered || (worktreeKind() === "custom" ? worktreeBasePath().trim() : "")
  }
  function cycleWorktreeBase(): void {
    const kind = worktreeKind()
    if (kind === "default") {
      kv.set(WORKTREE_BASE_KEY, PROJECT_SIBLING_BASE)
    } else if (kind === "nextToProject") {
      kv.set(WORKTREE_BASE_KEY, worktreeCustomPath())
    } else {
      kv.set(WORKTREE_BASE_CUSTOM_KEY, worktreeBasePath().trim())
      kv.set(WORKTREE_BASE_KEY, "")
    }
  }
  async function editWorktreeCustom(): Promise<void> {
    const next = await RenameTaskDialog.show(dialog, worktreeCustomPath(), {
      dialogTitle: t("settings.general.worktreeBaseTitle"),
      fieldLabel: t("settings.general.worktreeBaseField"),
      submitLabel: t("settings.action.save"),
      placeholder: `${PROJECT_DIR_TOKEN}/../worktrees`,
      allowEmpty: true,
    })
    if (next === undefined) return
    const raw = next.trim()
    if (raw.includes(PROJECT_DIR_TOKEN)) {
      if (!hasProjectDirToken(raw)) {
        await DialogConfirm.show(
          dialog,
          t("settings.general.worktreeBaseInvalidTitle"),
          t("settings.general.worktreeBaseTokenBody", { token: PROJECT_DIR_TOKEN }),
          "cancel",
        )
        return
      }
    } else if (raw) {
      const resolved = normalizeWorktreeBase(raw) ?? raw
      try {
        mkdirSync(resolved, { recursive: true })
        accessSync(resolved, fsConstants.W_OK)
      } catch (err) {
        await DialogConfirm.show(
          dialog,
          t("settings.general.worktreeBaseInvalidTitle"),
          t("settings.general.worktreeBaseUnusableBody", { path: resolved, error: errorMessage(err) }),
          "cancel",
        )
        return
      }
    }
    kv.set(WORKTREE_BASE_CUSTOM_KEY, raw)
    if (raw) kv.set(WORKTREE_BASE_KEY, raw)
    else if (worktreeKind() === "custom") kv.set(WORKTREE_BASE_KEY, "")
  }
  return {
    worktreeKind,
    worktreeKindLabel,
    worktreeCustomPath,
    cycleWorktreeBase,
    editWorktreeCustom,
  }
}

export function useSettingsPrefs(kv: KVContext, dialog: DialogContext) {
  const t = useT()
  return {
    ...notificationPrefs(kv),
    ...appearanceAndChromePrefs(kv),
    ...editorAndScrollbackPrefs(kv, dialog, t),
    ...worktreePrefs(kv, dialog, t),
  }
}

export type SettingsPrefs = ReturnType<typeof useSettingsPrefs>
