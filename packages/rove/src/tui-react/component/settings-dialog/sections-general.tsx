/** @jsxImportSource @opentui/react */

import { TextAttributes } from "@opentui/core"
import type { UsageSnapshotMap } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import {
  type NavLevel,
  SECTIONS,
  SECTIONS_SIDEBAR_WIDTH,
  type SectionId,
  generalLabelLayout,
  generalRows,
  languageRowId,
  rowIndex,
} from "@sma1lboy/rove-client/settings/model.ts"
import { engineDisplayName } from "@sma1lboy/rove-core/engine/interactive-command.ts"
import { LOCALES, type LocaleId } from "@sma1lboy/rove-core/i18n/catalog.ts"
import { displayWidth } from "@sma1lboy/rove-core/lib/display-width.ts"
import { usageRows } from "@sma1lboy/rove-core/lib/usage-core.ts"
import type { UsageShow } from "@sma1lboy/rove-core/state/usage-show.ts"
import { useMemo } from "react"
import { keyHintsToggleOn, toggleKeyHints } from "../../../tui/lib/keyboard-hints"
import { useKV } from "../../context/kv"
import { useTheme } from "../../context/theme"
import { useT } from "../../i18n"
import { useTerminalSize } from "../../lib/use-terminal-size"
import { useDialogPaddingX } from "../../ui/dialog"
import { Row, type SectionCursorProps, SubSection } from "./rows"
import { AppearanceSettingsSection } from "./sections-appearance"
import type { AppearanceSettings } from "./use-appearance-settings"
import type { SettingsPrefs } from "./use-settings-prefs"
import type { UpdateCheck } from "./use-update-check"

export function SettingsSectionSidebar(props: {
  level: NavLevel
  cursor: number
  switchSection: (id: SectionId) => void
}) {
  const { theme } = useTheme()
  const t = useT()
  return (
    <box flexDirection="column" flexShrink={0} width={SECTIONS_SIDEBAR_WIDTH}>
      {SECTIONS.map((s, i) => {
        const isSection = i === props.cursor
        const isSidebarFocused = isSection && props.level === "sidebar"
        const opensGroup = SECTIONS[i - 1]?.group !== s.group
        return (
          <box key={s.id} flexDirection="column" paddingTop={opensGroup && i > 0 ? 1 : 0}>
            {opensGroup ? (
              <text fg={theme.textMuted} attributes={TextAttributes.DIM} wrapMode="none">
                {` ${t(`settings.groups.${s.group}`)}`}
              </text>
            ) : null}
            <box
              paddingLeft={1}
              paddingRight={1}
              backgroundColor={isSidebarFocused ? theme.primary : undefined}
              onMouseUp={() => props.switchSection(s.id)}
            >
              <text
                fg={isSidebarFocused ? theme.selectedListItemText : isSection ? theme.accent : theme.textMuted}
                attributes={isSection ? TextAttributes.BOLD : undefined}
                wrapMode="none"
              >
                {t(`settings.sections.${s.id}`)}
              </text>
            </box>
          </box>
        )
      })}
    </box>
  )
}

function UsageDashboard(props: { usage: UsageSnapshotMap; show: UsageShow }) {
  const { theme } = useTheme()
  const t = useT()
  const toneColor = { ok: theme.success, warn: theme.warning, crit: theme.error } as const
  const now = Date.now()
  return (
    <box flexDirection="column" flexShrink={0} alignSelf="flex-start" gap={0}>
      {[...props.usage.entries()].map(([vendor, usage]) => (
        <box key={vendor} flexDirection="column" gap={0}>
          <text fg={theme.text} attributes={TextAttributes.BOLD} wrapMode="none">
            {`${engineDisplayName(vendor).toUpperCase()} ${t("settings.general.usage")}`}
          </text>
          {usageRows(usage, now, props.show).map((row) => (
            <box key={row.label} flexDirection="row" gap={1}>
              <text fg={theme.textMuted} wrapMode="none">
                {row.label}
              </text>
              <text fg={toneColor[row.tone]} wrapMode="none">
                {`${row.bar} ${row.percentText}`}
              </text>
              {row.resetText ? (
                <text fg={theme.textMuted} wrapMode="none">
                  {row.resetText}
                </text>
              ) : null}
            </box>
          ))}
        </box>
      ))}
    </box>
  )
}

export function GeneralSettingsSection(
  props: SectionCursorProps & {
    prefs: SettingsPrefs
    appearance: AppearanceSettings
    currentLocale: LocaleId
    selectLanguage: (locale: LocaleId) => void
    updateCheck: UpdateCheck
    usage?: UsageSnapshotMap | null
  },
) {
  const { prefs } = props
  const themeCtx = useTheme()
  const { theme } = themeCtx
  const t = useT()
  const kv = useKV()
  const rows = useMemo(() => generalRows(), [])
  const rowIdx = (id: string) => rowIndex(rows, id)
  const isBodyCursor = (row: number) => props.level === "body" && props.bodyRow === row
  const activate = (row: number, action: () => void) => () => {
    props.setLevel("body")
    props.setBodyRow(row)
    action()
  }
  const { labelColumn, showHint } = generalLabelLayout(useTerminalSize().width, useDialogPaddingX())
  const hint = (key: string): string | undefined => (showHint ? t(key) : undefined)
  const pad = (label: string) => label + " ".repeat(Math.max(0, labelColumn - displayWidth(label)))
  const check = (on: boolean) => (on ? "[x]" : "[ ]")
  const radio = (on: boolean) => (on ? "(●)" : "( )")

  const toastRow = rowIdx("toast")
  const soundRow = rowIdx("sound")
  const soundVolumeRow = rowIdx("sound-volume")
  const crossTaskRow = rowIdx("cross-task")
  const finishedAlertsRow = rowIdx("finished-alerts")
  const keyHintsRow = rowIdx("key-hints")
  const updateChannelRow = rowIdx("update-channel")
  const updateCheckRow = rowIdx("update-check")
  const updateNotifyRow = rowIdx("update-notify")
  const { info: checked, state: checkState } = props.updateCheck
  const checkLabelKey =
    checkState === "checking"
      ? "settings.general.updateChecking"
      : checked?.hasUpdate
        ? "settings.general.updateOpenPageRow"
        : "settings.general.updateCheck"
  const checkResult =
    checkState !== "done"
      ? null
      : checked === null
        ? { text: t("update.latestUnknown"), fg: theme.textMuted }
        : checked.hasUpdate
          ? { text: t("update.available", { version: checked.latest }), fg: theme.warning }
          : { text: t("update.upToDate"), fg: theme.success }
  const editorKindRow = rowIdx("editor-kind")
  const editorCustomRow = rowIdx("editor-custom")
  const worktreeBaseRow = rowIdx("worktree-base")
  const worktreeCustomRow = rowIdx("worktree-custom")
  const scrollbackRow = rowIdx("scrollback-rows")
  const tabStripHideSingleRow = rowIdx("tab-strip-hide-single")
  const usageShowRow = rowIdx("usage-show")
  const sidebarRowsRow = rowIdx("sidebar-rows")
  const archiveOnLastTabCloseRow = rowIdx("sidebar-archive-on-last-tab-close")

  return (
    <box flexDirection="row" gap={2}>
      <box flexDirection="column" gap={1} flexGrow={1} flexShrink={1}>
        <SubSection title={t("settings.general.language")} hint={t("settings.general.languageHint")}>
          {LOCALES.map((loc) => {
            const langRow = rowIdx(languageRowId(loc.id))
            const isSelected = props.currentLocale === loc.id
            return (
              <Row
                key={loc.id}
                cursor={isBodyCursor(langRow)}
                rowRef={props.rowRef(langRow)}
                onMouseUp={activate(langRow, () => props.selectLanguage(loc.id))}
                fg={isSelected ? theme.accent : theme.text}
                bold={isBodyCursor(langRow) || isSelected}
              >
                {`${radio(isSelected)} ${loc.label}`}
              </Row>
            )
          })}
        </SubSection>
        <AppearanceSettingsSection {...props} rows={rows} appearance={props.appearance} />
        <SubSection title={t("settings.general.notifications")} hint={t("settings.general.notificationsHint")}>
          <Row
            cursor={isBodyCursor(toastRow)}
            rowRef={props.rowRef(toastRow)}
            onMouseUp={activate(toastRow, prefs.toggleToast)}
            fg={prefs.toastEnabled() ? theme.accent : theme.textMuted}
            bold={true}
            hint={hint("settings.general.toastHint")}
          >
            {pad(`${check(prefs.toastEnabled())} ${t("settings.general.toast")}`)}
          </Row>
          <Row
            cursor={isBodyCursor(soundRow)}
            rowRef={props.rowRef(soundRow)}
            onMouseUp={activate(soundRow, prefs.toggleSound)}
            fg={prefs.soundEnabled() ? theme.accent : theme.textMuted}
            bold={true}
            hint={hint("settings.general.soundHint")}
          >
            {pad(`${check(prefs.soundEnabled())} ${t("settings.general.sound")}`)}
          </Row>
          <Row
            cursor={isBodyCursor(soundVolumeRow)}
            rowRef={props.rowRef(soundVolumeRow)}
            onMouseUp={activate(soundVolumeRow, prefs.cycleSoundVolume)}
            fg={prefs.soundEnabled() ? theme.accent : theme.textMuted}
            bold={true}
            hint={hint("settings.general.soundVolumeHint")}
          >
            {pad(t("settings.general.soundVolume", { percent: String(Math.round(prefs.soundVolume() * 100)) }))}
          </Row>
          <Row
            cursor={isBodyCursor(crossTaskRow)}
            rowRef={props.rowRef(crossTaskRow)}
            onMouseUp={activate(crossTaskRow, prefs.toggleCrossTask)}
            fg={prefs.crossTaskEnabled() ? theme.accent : theme.textMuted}
            bold={true}
            hint={hint("settings.general.crossTaskHint")}
          >
            {pad(`${check(prefs.crossTaskEnabled())} ${t("settings.general.crossTask")}`)}
          </Row>
          <Row
            cursor={isBodyCursor(finishedAlertsRow)}
            rowRef={props.rowRef(finishedAlertsRow)}
            onMouseUp={activate(finishedAlertsRow, prefs.toggleFinishedAlerts)}
            fg={prefs.finishedAlertsEnabled() ? theme.accent : theme.textMuted}
            bold={true}
            hint={hint("settings.general.finishedAlertsHint")}
          >
            {pad(`${check(prefs.finishedAlertsEnabled())} ${t("settings.general.finishedAlerts")}`)}
          </Row>
        </SubSection>
        <SubSection title={t("settings.general.keyHints")} hint={t("settings.general.keyHintsHint")}>
          <Row
            cursor={isBodyCursor(keyHintsRow)}
            rowRef={props.rowRef(keyHintsRow)}
            onMouseUp={activate(keyHintsRow, () => toggleKeyHints(kv))}
            fg={keyHintsToggleOn(kv) ? theme.accent : theme.textMuted}
            bold={true}
          >
            {pad(`${check(keyHintsToggleOn(kv))} ${t("settings.general.keyHintsShow")}`)}
          </Row>
        </SubSection>
        <SubSection title={t("settings.general.updates")} hint={t("settings.general.updatesHint")}>
          <Row
            cursor={isBodyCursor(updateChannelRow)}
            rowRef={props.rowRef(updateChannelRow)}
            onMouseUp={activate(updateChannelRow, prefs.cycleUpdateChannel)}
            fg={theme.accent}
            bold={true}
            hint={hint("settings.general.updateChannelHint")}
          >
            {pad(
              t("settings.general.updateChannel", {
                channel: t(`settings.general.updateChannelName.${prefs.updateChannel()}`),
              }),
            )}
          </Row>
          <Row
            cursor={isBodyCursor(updateNotifyRow)}
            rowRef={props.rowRef(updateNotifyRow)}
            onMouseUp={activate(updateNotifyRow, prefs.toggleUpdateNotify)}
            fg={prefs.updateNotify() ? theme.accent : theme.textMuted}
            bold={true}
            hint={hint("settings.general.updateNotifyHint")}
          >
            {pad(`${check(prefs.updateNotify())} ${t("settings.general.updateNotify")}`)}
          </Row>
          <Row
            cursor={isBodyCursor(updateCheckRow)}
            rowRef={props.rowRef(updateCheckRow)}
            onMouseUp={activate(updateCheckRow, props.updateCheck.press)}
            fg={theme.text}
            bold={isBodyCursor(updateCheckRow)}
            hint={hint("settings.general.updateCheckHint")}
          >
            {pad(t(checkLabelKey))}
          </Row>
          {checkResult ? <text fg={checkResult.fg}>{checkResult.text}</text> : null}
        </SubSection>
        <SubSection title={t("settings.general.editor")} hint={t("settings.general.editorHint")}>
          <Row
            cursor={isBodyCursor(editorKindRow)}
            rowRef={props.rowRef(editorKindRow)}
            onMouseUp={activate(editorKindRow, prefs.cycleEditorKind)}
            fg={theme.accent}
            bold={true}
            hint={hint("settings.general.editorRowHint")}
          >
            {pad(t("settings.general.editorRow", { kind: prefs.editorKind() }))}
          </Row>
          <Row
            cursor={isBodyCursor(editorCustomRow)}
            rowRef={props.rowRef(editorCustomRow)}
            onMouseUp={activate(editorCustomRow, () => void prefs.editEditorCustom())}
            fg={prefs.editorKind() === "custom" ? theme.text : theme.textMuted}
          >
            {t("settings.general.editorCustom", {
              cmd: prefs.editorCustomCommand().trim() || t("settings.general.editorCustomUnset"),
            })}
          </Row>
        </SubSection>
        <SubSection title={t("settings.general.worktree")} hint={t("settings.general.worktreeHint")}>
          <Row
            cursor={isBodyCursor(worktreeBaseRow)}
            rowRef={props.rowRef(worktreeBaseRow)}
            onMouseUp={activate(worktreeBaseRow, prefs.cycleWorktreeBase)}
            fg={theme.accent}
            bold={true}
            hint={hint("settings.general.worktreeBaseHint")}
          >
            {pad(t("settings.general.worktreeBase", { kind: prefs.worktreeKindLabel() }))}
          </Row>
          <Row
            cursor={isBodyCursor(worktreeCustomRow)}
            rowRef={props.rowRef(worktreeCustomRow)}
            onMouseUp={activate(worktreeCustomRow, () => void prefs.editWorktreeCustom())}
            fg={prefs.worktreeKind() === "custom" ? theme.text : theme.textMuted}
          >
            {t("settings.general.worktreeCustom", {
              path: prefs.worktreeCustomPath() || t("settings.general.worktreeCustomUnset"),
            })}
          </Row>
        </SubSection>
        <SubSection title={t("settings.general.terminal")} hint={t("settings.general.terminalHint")}>
          <Row
            cursor={isBodyCursor(scrollbackRow)}
            rowRef={props.rowRef(scrollbackRow)}
            onMouseUp={activate(scrollbackRow, () => void prefs.editScrollbackRows())}
            fg={theme.accent}
            bold={true}
            hint={hint("settings.general.scrollbackRowHint")}
          >
            {pad(t("settings.general.scrollbackRow", { rows: String(prefs.scrollbackRows()) }))}
          </Row>
          <Row
            cursor={isBodyCursor(tabStripHideSingleRow)}
            rowRef={props.rowRef(tabStripHideSingleRow)}
            onMouseUp={activate(tabStripHideSingleRow, prefs.cycleTabStripMode)}
            fg={theme.accent}
            bold={true}
          >
            {t("settings.general.tabStripRow", {
              mode: t(`settings.general.tabStripMode.${prefs.tabStripMode()}`),
            })}
          </Row>
        </SubSection>
        <SubSection title={t("settings.general.sidebarTitle")} hint={t("settings.general.sidebarHint")}>
          <Row
            cursor={isBodyCursor(sidebarRowsRow)}
            rowRef={props.rowRef(sidebarRowsRow)}
            onMouseUp={activate(sidebarRowsRow, prefs.cycleSidebarRows)}
            fg={theme.accent}
            bold={true}
          >
            {t("settings.general.sidebarRowsRow", {
              mode: t(`settings.general.sidebarRowsMode.${prefs.sidebarRows()}`),
            })}
          </Row>
          <Row
            cursor={isBodyCursor(archiveOnLastTabCloseRow)}
            rowRef={props.rowRef(archiveOnLastTabCloseRow)}
            onMouseUp={activate(archiveOnLastTabCloseRow, prefs.toggleArchiveOnLastTabClose)}
            fg={prefs.archiveOnLastTabClose() ? theme.accent : theme.textMuted}
            bold={true}
            hint={hint("settings.general.archiveOnLastTabCloseHint")}
          >
            {pad(`${check(prefs.archiveOnLastTabClose())} ${t("settings.general.archiveOnLastTabClose")}`)}
          </Row>
        </SubSection>
        <SubSection title={t("settings.general.usageShowTitle")} hint={t("settings.general.usageShowHint")}>
          <Row
            cursor={isBodyCursor(usageShowRow)}
            rowRef={props.rowRef(usageShowRow)}
            onMouseUp={activate(usageShowRow, prefs.cycleUsageShow)}
            fg={theme.accent}
            bold={true}
          >
            {t("settings.general.usageShowRow", {
              mode: t(`settings.general.usageShowMode.${prefs.usageShow()}`),
            })}
          </Row>
        </SubSection>
      </box>
      {props.usage && props.usage.size > 0 ? <UsageDashboard usage={props.usage} show={prefs.usageShow()} /> : null}
    </box>
  )
}
