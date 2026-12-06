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
} from "@sma1lboy/rove-core/lib/editor-prefs.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/error-message.ts"
import { FINISHED_ALERTS_KEY } from "@sma1lboy/rove-core/lib/notify-state.ts"
import { RELEASE_CHANNELS, type ReleaseChannel } from "@sma1lboy/rove-core/release-channels.ts"
import { AUTO_STATUS_KEY } from "@sma1lboy/rove-core/state/auto-status.ts"
import {
  COLORBLIND_KEY,
  type ColorblindMode,
  DEFAULT_COLORBLIND,
  normalizeColorblind,
} from "@sma1lboy/rove-core/state/colorblind.ts"
import { DISPATCHER_KEY } from "@sma1lboy/rove-core/state/dispatcher.ts"
import {
  DEFAULT_GLYPH_SET,
  GLYPH_SET_KEY,
  type GlyphSetName,
  normalizeGlyphSet,
} from "@sma1lboy/rove-core/state/glyph-set.ts"
import {
  DEFAULT_RUNNING_TITLE,
  RUNNING_TITLE_KEY,
  type RunningTitle,
  normalizeRunningTitle,
} from "@sma1lboy/rove-core/state/running-title.ts"
import {
  DEFAULT_SCROLLBACK_ROWS,
  SCROLLBACK_ROWS_KEY,
  normalizeScrollbackRows,
} from "@sma1lboy/rove-core/state/scrollback.ts"
import { ARCHIVE_ON_LAST_TAB_CLOSE_KEY, isArchiveOnLastTabClose } from "@sma1lboy/rove-core/state/sidebar-archive.ts"
import { RAIL_FOLD_STYLE_KEY } from "@sma1lboy/rove-core/state/sidebar-collapsed.ts"
import { SIDEBAR_ROWS_KEY, type SidebarRowStyle, normalizeSidebarRows } from "@sma1lboy/rove-core/state/sidebar-rows.ts"
import {
  DEFAULT_SOUND_VOLUME,
  SOUND_VOLUME_KEY,
  nextSoundVolume,
  normalizeSoundVolume,
} from "@sma1lboy/rove-core/state/sound-volume.ts"
import { SPLIT_STYLE_KEY, type SplitStyle, normalizeSplitStyle } from "@sma1lboy/rove-core/state/split-style.ts"
import {
  TAB_STRIP_HIDE_SINGLE_KEY,
  TAB_STRIP_MODES,
  TAB_STRIP_MODE_KEY,
  type TabStripMode,
  resolveTabStripMode,
} from "@sma1lboy/rove-core/state/tab-strip.ts"
import {
  DEFAULT_TASK_COLORS,
  TASK_COLORS_KEY,
  type TaskColors,
  normalizeTaskColors,
} from "@sma1lboy/rove-core/state/task-colors.ts"
import {
  UPDATE_CHANNEL_KEY,
  UPDATE_NOTIFY_KEY,
  normalizeReleaseChannel,
  updateNotifyEnabled,
} from "@sma1lboy/rove-core/state/update-channel.ts"
import {
  USAGE_SHOWS,
  USAGE_SHOW_KEY,
  type UsageShow,
  normalizeUsageShow,
} from "@sma1lboy/rove-core/state/usage-show.ts"
import {
  DEFAULT_WORKING_BORDER,
  WORKING_BORDER_KEY,
  type WorkingBorder,
  normalizeWorkingBorder,
} from "@sma1lboy/rove-core/state/working-border.ts"
import {
  PROJECT_DIR_TOKEN,
  PROJECT_SIBLING_BASE,
  WORKTREE_BASE_CUSTOM_KEY,
  WORKTREE_BASE_KEY,
  type WorktreeBaseKind,
  hasProjectDirToken,
  normalizeWorktreeBase,
  worktreeBaseKindOf,
} from "@sma1lboy/rove-core/state/worktree-base.ts"
import { channelOf } from "@sma1lboy/rove-core/version.ts"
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

export function useSettingsPrefs(kv: KVContext, dialog: DialogContext) {
  const t = useT()

  function toastEnabled(): boolean {
    return (kv.get("notifications.toast.enabled", true) as boolean) !== false
  }
  function soundEnabled(): boolean {
    return (kv.get("notifications.sound.enabled", true) as boolean) !== false
  }
  function toggleToast(): void {
    kv.set("notifications.toast.enabled", !toastEnabled())
  }
  function toggleSound(): void {
    kv.set("notifications.sound.enabled", !soundEnabled())
  }
  function soundVolume(): number {
    return normalizeSoundVolume(kv.get(SOUND_VOLUME_KEY, DEFAULT_SOUND_VOLUME))
  }
  function cycleSoundVolume(): void {
    kv.set(SOUND_VOLUME_KEY, nextSoundVolume(soundVolume()))
  }
  function crossTaskEnabled(): boolean {
    return (kv.get("notifications.crossTask.enabled", true) as boolean) !== false
  }
  function toggleCrossTask(): void {
    kv.set("notifications.crossTask.enabled", !crossTaskEnabled())
  }
  function finishedAlertsEnabled(): boolean {
    return (kv.get(FINISHED_ALERTS_KEY, true) as boolean) !== false
  }
  function toggleFinishedAlerts(): void {
    kv.set(FINISHED_ALERTS_KEY, !finishedAlertsEnabled())
  }

  function prefixTapPresentation(): PrefixTapPresentation {
    return normalizePrefixTapPresentation(kv.get(PREFIX_TAP_PRESENTATION_KEY))
  }
  function selectPrefixTapPresentation(next: PrefixTapPresentation): void {
    kv.set(PREFIX_TAP_PRESENTATION_KEY, next)
  }
  function splitStyle(): SplitStyle {
    return normalizeSplitStyle(kv.get(SPLIT_STYLE_KEY))
  }
  function selectSplitStyle(style: SplitStyle): void {
    kv.set(SPLIT_STYLE_KEY, style)
  }

  function updateChannel(): ReleaseChannel {
    return normalizeReleaseChannel(kv.get(UPDATE_CHANNEL_KEY)) ?? channelOf()
  }
  function cycleUpdateChannel(): void {
    const at = RELEASE_CHANNELS.indexOf(updateChannel())
    kv.set(UPDATE_CHANNEL_KEY, RELEASE_CHANNELS[(at + 1) % RELEASE_CHANNELS.length])
  }
  function updateNotify(): boolean {
    return updateNotifyEnabled(kv.get(UPDATE_NOTIFY_KEY))
  }
  function toggleUpdateNotify(): void {
    kv.set(UPDATE_NOTIFY_KEY, !updateNotify())
  }

  function tabStripMode(): TabStripMode {
    return resolveTabStripMode(kv.get(TAB_STRIP_MODE_KEY, undefined), kv.get(TAB_STRIP_HIDE_SINGLE_KEY, undefined))
  }
  function cycleTabStripMode(): void {
    const next = TAB_STRIP_MODES[(TAB_STRIP_MODES.indexOf(tabStripMode()) + 1) % TAB_STRIP_MODES.length]
    kv.set(TAB_STRIP_MODE_KEY, next)
  }

  function sidebarRows(): SidebarRowStyle {
    return normalizeSidebarRows(kv.get(SIDEBAR_ROWS_KEY, undefined))
  }
  function cycleSidebarRows(): void {
    kv.set(SIDEBAR_ROWS_KEY, sidebarRows() === "twoLine" ? "single" : "twoLine")
  }
  function archiveOnLastTabClose(): boolean {
    return isArchiveOnLastTabClose(kv.get(ARCHIVE_ON_LAST_TAB_CLOSE_KEY, false))
  }
  function toggleArchiveOnLastTabClose(): void {
    kv.set(ARCHIVE_ON_LAST_TAB_CLOSE_KEY, !archiveOnLastTabClose())
  }
  function usageShow(): UsageShow {
    return normalizeUsageShow(kv.get(USAGE_SHOW_KEY, undefined))
  }
  function cycleUsageShow(): void {
    kv.set(USAGE_SHOW_KEY, USAGE_SHOWS[(USAGE_SHOWS.indexOf(usageShow()) + 1) % USAGE_SHOWS.length])
  }

  function remoteProjectsEnabled(): boolean {
    return kv.get("experimental.remoteProjects", false) === true
  }
  function toggleRemoteProjects(): void {
    kv.set("experimental.remoteProjects", !remoteProjectsEnabled())
  }
  function autoStatusOn(): boolean {
    return kv.get(AUTO_STATUS_KEY, false) === true
  }
  function toggleAutoStatus(): void {
    kv.set(AUTO_STATUS_KEY, !autoStatusOn())
  }
  function dispatcherOn(): boolean {
    return kv.get(DISPATCHER_KEY, false) === true
  }
  function toggleDispatcher(): void {
    kv.set(DISPATCHER_KEY, !dispatcherOn())
  }
  function railFoldStyle(): CollapsedRailStyle {
    const raw = kv.get(RAIL_FOLD_STYLE_KEY, DEFAULT_COLLAPSED_RAIL_STYLE)
    return COLLAPSED_RAIL_STYLES.includes(raw as CollapsedRailStyle)
      ? (raw as CollapsedRailStyle)
      : DEFAULT_COLLAPSED_RAIL_STYLE
  }
  function selectRailFoldStyle(style: CollapsedRailStyle): void {
    kv.set(RAIL_FOLD_STYLE_KEY, style)
  }
  function workingBorder(): WorkingBorder {
    return normalizeWorkingBorder(kv.get(WORKING_BORDER_KEY, DEFAULT_WORKING_BORDER))
  }
  function selectWorkingBorder(style: WorkingBorder): void {
    kv.set(WORKING_BORDER_KEY, style)
  }
  function taskColors(): TaskColors {
    return normalizeTaskColors(kv.get(TASK_COLORS_KEY, DEFAULT_TASK_COLORS))
  }
  function selectTaskColors(value: TaskColors): void {
    kv.set(TASK_COLORS_KEY, value)
  }
  function glyphSet(): GlyphSetName {
    return normalizeGlyphSet(kv.get(GLYPH_SET_KEY, DEFAULT_GLYPH_SET))
  }
  function selectGlyphSet(name: GlyphSetName): void {
    kv.set(GLYPH_SET_KEY, name)
  }
  function colorblind(): ColorblindMode {
    return normalizeColorblind(kv.get(COLORBLIND_KEY, DEFAULT_COLORBLIND))
  }
  function selectColorblind(mode: ColorblindMode): void {
    kv.set(COLORBLIND_KEY, mode)
  }
  function runningTitle(): RunningTitle {
    return normalizeRunningTitle(kv.get(RUNNING_TITLE_KEY, DEFAULT_RUNNING_TITLE))
  }
  function selectRunningTitle(style: RunningTitle): void {
    kv.set(RUNNING_TITLE_KEY, style)
  }
  function editorKind(): EditorKind {
    return normalizeEditorKind(kv.get(EDITOR_KIND_KEY, DEFAULT_EDITOR_KIND))
  }
  function cycleEditorKind(): void {
    const i = EDITOR_KINDS.indexOf(editorKind())
    const next = EDITOR_KINDS[(i + 1) % EDITOR_KINDS.length]
    if (next) kv.set(EDITOR_KIND_KEY, next)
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
    toastEnabled,
    toggleToast,
    soundEnabled,
    soundVolume,
    cycleSoundVolume,
    toggleSound,
    crossTaskEnabled,
    finishedAlertsEnabled,
    toggleFinishedAlerts,
    toggleCrossTask,
    prefixTapPresentation,
    selectPrefixTapPresentation,
    splitStyle,
    selectSplitStyle,
    updateChannel,
    cycleUpdateChannel,
    updateNotify,
    toggleUpdateNotify,
    railFoldStyle,
    selectRailFoldStyle,
    workingBorder,
    selectWorkingBorder,
    taskColors,
    selectTaskColors,
    glyphSet,
    selectGlyphSet,
    colorblind,
    selectColorblind,
    runningTitle,
    selectRunningTitle,
    remoteProjectsEnabled,
    toggleRemoteProjects,
    autoStatusOn,
    toggleAutoStatus,
    dispatcherOn,
    toggleDispatcher,
    editorKind,
    cycleEditorKind,
    editorCustomCommand,
    editEditorCustom,
    scrollbackRows,
    editScrollbackRows,
    tabStripMode,
    cycleTabStripMode,
    usageShow,
    sidebarRows,
    cycleSidebarRows,
    archiveOnLastTabClose,
    toggleArchiveOnLastTabClose,
    cycleUsageShow,
    worktreeKind,
    worktreeKindLabel,
    worktreeCustomPath,
    cycleWorktreeBase,
    editWorktreeCustom,
  }
}

export type SettingsPrefs = ReturnType<typeof useSettingsPrefs>
