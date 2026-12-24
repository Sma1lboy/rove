/** @jsxImportSource @opentui/react */

import { type BoxRenderable, TextAttributes } from "@opentui/core"
import {
  type ModSettingRowView,
  displaySettingValue,
  isBooleanOn,
} from "@sma1lboy/rove-client/lib/mod-settings-core.ts"
import type { ModRowView } from "@sma1lboy/rove-client/lib/mods-core.ts"
import { intlLocale } from "@sma1lboy/rove-core/i18n/index.ts"
import { relativeAgo } from "@sma1lboy/rove-core/lib/pure/display/relative-time.ts"
import { useTheme } from "../../context/theme"
import { useT } from "../../i18n"
import type { SectionCursorProps } from "./rows"

function toggleRowOffsets(mods: readonly ModRowView[]): number[] {
  const offsets: number[] = []
  let next = 0
  for (const mod of mods) {
    offsets.push(next)
    next += 1 + mod.settings.length
  }
  return offsets
}

function SettingRow(props: {
  setting: ModSettingRowView
  cursor: boolean
  rowRef: (r: BoxRenderable | null) => (() => void) | undefined
  onActivate: () => void
}) {
  const { theme } = useTheme()
  const t = useT()
  const { setting } = props
  const value =
    setting.type === "boolean"
      ? isBooleanOn(setting.value)
        ? t("settings.general.on")
        : t("settings.general.off")
      : displaySettingValue(setting) || t("settings.mods.settingUnset")
  return (
    <box
      ref={props.rowRef}
      flexDirection="row"
      gap={1}
      paddingLeft={5}
      paddingRight={1}
      backgroundColor={props.cursor ? theme.primary : undefined}
      onMouseUp={props.onActivate}
    >
      <text fg={props.cursor ? theme.selectedListItemText : theme.text} wrapMode="none">
        {setting.label}
      </text>
      <text
        fg={props.cursor ? theme.selectedListItemText : setting.defaulted ? theme.textMuted : theme.accent}
        wrapMode="none"
      >
        {value}
      </text>
    </box>
  )
}

export function ModSettingsSection(
  props: SectionCursorProps & {
    mods: readonly ModRowView[]
    toggle: (id: string) => void
    editSetting: (modId: string, key: string) => void
  },
) {
  const { theme } = useTheme()
  const t = useT()
  const now = Date.now()
  const isBodyCursor = (row: number) => props.level === "body" && props.bodyRow === row
  const offsets = toggleRowOffsets(props.mods)
  return (
    <box flexDirection="column" gap={1}>
      <text fg={theme.text} attributes={TextAttributes.BOLD}>
        {t("settings.mods.title")}
      </text>
      <text fg={theme.textMuted} wrapMode="word">
        {t(props.mods.some((mod) => !mod.builtIn) ? "settings.mods.hint" : "settings.mods.empty")}
      </text>
      {props.mods.length === 0 ? null : (
        <box flexDirection="column" gap={0}>
          {props.mods.map((mod, i) => {
            const toggleRow = offsets[i] ?? 0
            const isCursor = isBodyCursor(toggleRow)
            return (
              <box key={mod.id} flexDirection="column" gap={0}>
                <box
                  ref={props.rowRef(toggleRow)}
                  flexDirection="row"
                  gap={1}
                  paddingLeft={1}
                  paddingRight={1}
                  backgroundColor={isCursor ? theme.primary : undefined}
                  onMouseUp={() => {
                    props.setLevel("body")
                    props.setBodyRow(toggleRow)
                    props.toggle(mod.id)
                  }}
                >
                  <text
                    fg={isCursor ? theme.selectedListItemText : mod.enabled ? theme.accent : theme.textMuted}
                    attributes={TextAttributes.BOLD}
                    wrapMode="none"
                  >
                    {`${mod.enabled ? "[x]" : "[ ]"} ${mod.id}`}
                  </text>
                  <text fg={isCursor ? theme.selectedListItemText : theme.textMuted} wrapMode="none">
                    {mod.builtIn
                      ? t(mod.enabled ? "settings.mods.sourceBuiltInInstalled" : "settings.mods.sourceBuiltIn")
                      : `v${mod.version}  ${
                          mod.linked
                            ? t("settings.mods.sourceLink", { path: mod.source })
                            : t("settings.mods.sourceGithub", { spec: mod.source })
                        }`}
                  </text>
                  {mod.updateAvailable ? (
                    <text fg={theme.warning} wrapMode="none">
                      {t("settings.mods.updateAvailable")}
                    </text>
                  ) : null}
                </box>
                {mod.builtIn ? null : (
                  <box flexDirection="row" gap={1} paddingLeft={5} paddingRight={1}>
                    <text fg={mod.declares ? theme.textMuted : theme.warning} wrapMode="none">
                      {mod.declares
                        ? mod.declares.engines > 0
                          ? t("settings.mods.declaresWithEngines", {
                              actions: String(mod.declares.actions),
                              events: String(mod.declares.events),
                              panes: String(mod.declares.panes),
                              engines: String(mod.declares.engines),
                            })
                          : t("settings.mods.declares", {
                              actions: String(mod.declares.actions),
                              events: String(mod.declares.events),
                              panes: String(mod.declares.panes),
                            })
                        : t("settings.mods.manifestUnreadable")}
                    </text>
                    {mod.declares && mod.declares.pages > 0 ? (
                      <text fg={theme.textMuted} wrapMode="none">
                        {t("settings.mods.declaresPages", { pages: String(mod.declares.pages) })}
                      </text>
                    ) : null}
                    <text
                      fg={
                        !mod.platformOk || mod.lastRun?.running
                          ? theme.warning
                          : mod.lastRun?.ok === false
                            ? theme.error
                            : theme.textMuted
                      }
                      wrapMode="none"
                    >
                      {!mod.platformOk
                        ? t("settings.mods.unsupportedPlatform")
                        : mod.lastRun
                          ? t("settings.mods.lastRun", {
                              label: mod.lastRun.label,
                              status: mod.lastRun.running
                                ? t("settings.mods.runRunning")
                                : mod.lastRun.ok
                                  ? t("settings.mods.runOk")
                                  : mod.lastRun.spawnError
                                    ? t("settings.mods.runFailed")
                                    : t("settings.mods.runExit", { code: String(mod.lastRun.exitCode) }),
                              ago: relativeAgo(mod.lastRun.at, intlLocale(), now),
                            })
                          : mod.hooksDeclared
                            ? t("settings.mods.neverRun")
                            : t("settings.mods.noHooks")}
                    </text>
                  </box>
                )}
                {mod.pageErrors.map((detail) => (
                  <text key={detail} fg={theme.warning} paddingLeft={5} wrapMode="word">
                    {t("settings.mods.pageFailed", { detail })}
                  </text>
                ))}
                {mod.settings.map((setting, s) => (
                  <SettingRow
                    key={setting.key}
                    setting={setting}
                    cursor={isBodyCursor(toggleRow + 1 + s)}
                    rowRef={props.rowRef(toggleRow + 1 + s)}
                    onActivate={() => {
                      props.setLevel("body")
                      props.setBodyRow(toggleRow + 1 + s)
                      props.editSetting(mod.id, setting.key)
                    }}
                  />
                ))}
              </box>
            )
          })}
        </box>
      )}
    </box>
  )
}
