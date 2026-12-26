import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { Group, IntRow, Toggle } from "@sma1lboy/rove-ui/settings-rows.tsx"
import { type ReactNode, useState } from "react"
import { BridgeRequestError } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import { BUNDLED_MONO_FONTS } from "../lib/bundled-fonts.ts"
import type { AppModel } from "../model.ts"
import { RAIL_GROUPS, RAIL_GROUP_LABEL, type RailGroup, railGroup, setRailGroup } from "../rail/rail-group.ts"
import { useMode } from "../sessions/task-colors.ts"
import { useNarrow } from "../shell/layout.ts"
import { openSettings } from "../shell/open-actions.ts"
import { STATUS_MARKS, type StatusMarkStyle, setStatusMarkStyle, useStatusMarkStyle } from "../shell/status-mark.ts"
import { useStore } from "../store.ts"
import { ThemePackageNotes } from "../theme-package/settings-errors.tsx"
import { chatSidebar, setChatSidebar } from "../transcript/chat-mode.ts"
import { closeDialog, settingsAt, toast } from "../ui.ts"
import { Choice, TextRow } from "../ui/controls/settings-rows.tsx"
import { type Mode, fontFamilyFor, resolveFontFamily, themeFor, themesFor } from "./prefs-theme.ts"
import { type PrefKey, type Prefs, choicesOf, setPref, usePrefs } from "./prefs.ts"
import { ts } from "./settings-copy.ts"
import { FontSample, RunningTitleSample, StatusMarkSample } from "./settings-preview.tsx"
import { ThemeGallery } from "./settings-theme-gallery.tsx"

const CHOICE_LABEL: Partial<Record<PrefKey, Record<string, string>>> = {
  themeMode: { dark: "appearance.modeDark", light: "appearance.modeLight", auto: "appearance.modeAuto" },
  focusAccent: {
    primary: "general.accentPrimary",
    success: "general.accentSuccess",
    info: "general.accentInfo",
  },
  splitStyle: {
    box: "general.splitBox",
    line: "general.splitLine",
    rail: "general.splitRail",
    rule: "general.splitRule",
  },
  railFold: {
    glyphs: "general.railFoldGlyphs",
    initials: "general.railFoldInitials",
    hairline: "general.railFoldHairline",
  },
  runningTitle: { shimmer: "appearance.titleShimmer", still: "appearance.titleStill" },
}

const STATUS_MARK_LABEL: Record<StatusMarkStyle, string> = {
  engine: "settings.appearance.statusMarkEngine",
  both: "settings.appearance.statusMarkBoth",
  dots: "settings.appearance.statusMarkDots",
}

const SETTINGS_STYLES: readonly Prefs["settingsStyle"][] = ["window", "page"]
const STATUS_GLYPHS: readonly Prefs["statusGlyph"][] = ["dots", "moon"]
const TERM_FONT_WEIGHTS: readonly Prefs["termFontWeight"][] = [400, 500, 600]
const TERM_CURSOR_STYLES: readonly Prefs["termCursorStyle"][] = ["block", "bar", "underline"]

type EnumKey = keyof typeof CHOICE_LABEL & PrefKey
type FlagKey = "taskColors" | "colorblind"

function FontRow(props: {
  client: AppModel["client"]
  prefKey: "monoFont" | "uiFont"
  kind: "mono" | "ui"
  settingId: string
  label: string
  hint: string
  placeholder: string
  themeFont: string | null
}) {
  const saved = usePrefs().prefs[props.prefKey]
  const commitFont = (next: string) => {
    const setting = t(`settings.appearance.${props.prefKey}`)
    const example = props.kind === "mono" ? "JetBrains Mono" : "Inter"
    void setPref(props.client, props.prefKey, next, {
      optimistic: false,
      onError: (err) => {
        if (err instanceof BridgeRequestError && err.code !== "BAD_ARGS") {
          toast(err.message, "error")
          return
        }
        const why = err instanceof BridgeRequestError ? err.message : ""
        const key = /at most \d+ characters/.test(why)
          ? "settings.appearance.fontTooLong"
          : /control characters/.test(why)
            ? "settings.appearance.fontBadChars"
            : "settings.appearance.fontInvalid"
        toast(t(key, { setting, example }), "error")
      },
    })
  }
  return (
    <TextRow
      settingId={props.settingId}
      label={props.label}
      hint={props.hint}
      placeholder={props.placeholder}
      clearLabel={t("settings.appearance.fontClear")}
      value={saved}
      suggest={props.kind === "mono" ? BUNDLED_MONO_FONTS : undefined}
      sample={(draft) => <FontSample kind={props.kind} family={resolveFontFamily(draft, props.themeFont)} />}
      onCommit={commitFont}
    />
  )
}

function SizeRow(props: {
  client: AppModel["client"]
  prefKey: "termFontSize" | "uiFontSize" | "railRowHeight" | "termLineHeight" | "termLetterSpacing"
  hint?: string
  step?: number
  sample?: ReactNode
}) {
  const state = usePrefs()
  const range = state.options[props.prefKey]
  const bounds = range && "min" in range ? range : { min: 9, max: 32 }
  return (
    <IntRow
      live
      settingId={`appearance.${props.prefKey}`}
      label={t(`settings.appearance.${props.prefKey}`)}
      hint={props.hint}
      sample={props.sample}
      value={state.prefs[props.prefKey]}
      min={bounds.min}
      max={bounds.max}
      step={props.step}
      onCommit={(px) => void setPref(props.client, props.prefKey, px)}
    />
  )
}

export function AppearanceSection({ model }: { model: AppModel }) {
  const { client } = model
  const state = usePrefs()
  const grouping = useStore(railGroup)
  const narrow = useNarrow()
  const sidebar = useStore(chatSidebar)
  const mark = useStatusMarkStyle()
  const pick = <K extends PrefKey>(key: K, value: Prefs[K]) => void setPref(client, key, value)
  const shown = useMode()
  const auto = state.prefs.themeMode === "auto"
  const [editing, setEditing] = useState<Mode | null>(null)
  const slot: Mode = auto ? (editing ?? shown) : shown
  const themeFont = fontFamilyFor(state.themes, themeFor(state.prefs, shown))

  const choice = (key: EnumKey, label: string, hint?: string, sample?: ReactNode) => (
    <Choice
      settingId={`appearance.${key}`}
      label={ts(label)}
      hint={hint}
      sample={sample}
      value={state.prefs[key] as string}
      picks={choicesOf(state, key).map((value) => ({
        value: value as string,
        label:
          key === "themeMode" && value === "auto"
            ? t("prefs.modeAuto")
            : ts(CHOICE_LABEL[key]?.[String(value)] ?? String(value)),
      }))}
      onPick={(next) => pick(key, next as never)}
    />
  )
  const flag = (key: FlagKey, label: string, hint?: string) => (
    <Toggle
      settingId={`appearance.${key}`}
      label={ts(label)}
      hint={hint}
      checked={state.prefs[key] === "on"}
      onChange={(next) => pick(key, next ? "on" : "off")}
    />
  )

  return (
    <>
      <Group>
        {choice("themeMode", "general.themeMode")}
        <ThemeGallery
          model={model}
          label={ts("general.theme")}
          prefKey={slot === "light" ? "themeLight" : "themeDark"}
          themes={themesFor(state.themes, slot)}
          value={themeFor(state.prefs, slot)}
          mode={slot}
          head={
            auto && (
              <Segmented<Mode>
                label={ts("general.theme")}
                value={slot}
                picks={(["light", "dark"] as const).map((m) => ({
                  value: m,
                  label: `${ts(m === "light" ? "general.themeLight" : "general.themeDark")} · ${themeFor(state.prefs, m)}`,
                }))}
                onPick={setEditing}
              />
            )
          }
        />
        <ThemePackageNotes model={model} />
      </Group>
      <Group title={t("settings.appearance.groupFonts")}>
        <FontRow
          client={client}
          prefKey="monoFont"
          kind="mono"
          settingId="appearance.monoFont"
          label={t("settings.appearance.monoFont")}
          hint={t("settings.appearance.monoFontNote")}
          placeholder={
            themeFont
              ? t("settings.appearance.fontThemePlaceholder", { font: themeFont })
              : t("settings.appearance.monoFontPlaceholder")
          }
          themeFont={themeFont}
        />
        <SizeRow
          client={client}
          prefKey="termFontSize"
          hint={t("settings.appearance.termFontSizeNote")}
          sample={
            <FontSample
              kind="mono"
              family={resolveFontFamily(state.prefs.monoFont, themeFont)}
              size={state.prefs.termFontSize}
              weight={state.prefs.termFontWeight}
            />
          }
        />
        <Choice<Prefs["termFontWeight"]>
          settingId="appearance.termFontWeight"
          label={t("settings.appearance.termFontWeight")}
          value={state.prefs.termFontWeight}
          picks={TERM_FONT_WEIGHTS.map((value) => ({ value, label: t(`settings.appearance.termFontWeight${value}`) }))}
          onPick={(next) => pick("termFontWeight", next)}
        />
        <SizeRow client={client} prefKey="termLineHeight" step={5} hint={t("settings.appearance.termLineHeightNote")} />
        <SizeRow client={client} prefKey="termLetterSpacing" />
        <Toggle
          settingId="appearance.fontLigatures"
          label={t("settings.appearance.fontLigatures")}
          hint={t("settings.appearance.fontLigaturesNote")}
          checked={state.prefs.fontLigatures}
          onChange={(next) => pick("fontLigatures", next)}
        />
        <Choice<Prefs["termCursorStyle"]>
          settingId="appearance.termCursorStyle"
          label={t("settings.appearance.termCursorStyle")}
          hint={t("settings.appearance.termCursorStyleNote")}
          value={state.prefs.termCursorStyle}
          picks={TERM_CURSOR_STYLES.map((value) => ({ value, label: t(`settings.appearance.termCursor_${value}`) }))}
          onPick={(next) => pick("termCursorStyle", next)}
        />
        <Toggle
          settingId="appearance.termCursorBlink"
          label={t("settings.appearance.termCursorBlink")}
          checked={state.prefs.termCursorBlink}
          onChange={(next) => pick("termCursorBlink", next)}
        />
        <FontRow
          client={client}
          prefKey="uiFont"
          kind="ui"
          settingId="appearance.uiFont"
          label={t("settings.appearance.uiFont")}
          hint={t("settings.appearance.uiFontNote")}
          placeholder={t("settings.appearance.uiFontPlaceholder")}
          themeFont={null}
        />
        <SizeRow client={client} prefKey="uiFontSize" hint={t("settings.appearance.uiFontSizeNote")} />
      </Group>
      <Group title={t("settings.appearance.groupColours")}>
        {choice("focusAccent", "general.focusAccent", ts("general.focusAccentHint"))}
        {flag("taskColors", "general.taskColors", t("settings.appearance.taskColorsNote"))}
        {flag("colorblind", "general.colorblind", t("settings.appearance.colorblindNote"))}
      </Group>
      <Group title={t("settings.appearance.groupTasks")}>
        <SizeRow client={client} prefKey="railRowHeight" hint={t("settings.appearance.railRowHeightNote")} />
        {choice("runningTitle", "general.runningTitle", undefined, <RunningTitleSample />)}
        {choice("splitStyle", "general.splitStyle")}
        {choice("railFold", "general.railFold", ts("general.railFoldHint"))}
        {!narrow && (
          <Choice<Prefs["settingsStyle"]>
            settingId="appearance.settingsStyle"
            label={t("settings.appearance.settingsStyle")}
            value={state.prefs.settingsStyle}
            picks={SETTINGS_STYLES.map((value) => ({
              value,
              label: t(`settings.appearance.settingsStyle_${value}`),
            }))}
            onPick={(next) => {
              pick("settingsStyle", next)
              closeDialog()
              settingsAt.set(null)
              openSettings(model, "appearance", "appearance.settingsStyle")
            }}
          />
        )}
        <Choice<RailGroup>
          settingId="appearance.railGroup"
          label={t("settings.appearance.railGroup")}
          value={grouping}
          picks={RAIL_GROUPS.map((value) => ({
            value,
            label: t(RAIL_GROUP_LABEL[value]),
          }))}
          onPick={setRailGroup}
        />
        <Toggle
          settingId="appearance.railFoldShowsActive"
          label={t("settings.appearance.railFoldShowsActive")}
          hint={t("settings.appearance.railFoldShowsActiveNote")}
          checked={state.prefs.railFoldShowsActive}
          onChange={(next) => pick("railFoldShowsActive", next)}
        />
        <Toggle
          settingId="appearance.chatSidebar"
          label={t("settings.appearance.chatSidebar")}
          hint={t("settings.appearance.chatSidebarNote")}
          checked={sidebar}
          onChange={setChatSidebar}
        />
        <Choice<StatusMarkStyle>
          settingId="appearance.statusMark"
          label={t("settings.appearance.statusMark")}
          sample={<StatusMarkSample model={model} />}
          value={mark}
          picks={STATUS_MARKS.map((value) => ({
            value,
            label: t(STATUS_MARK_LABEL[value]),
          }))}
          onPick={(next) => setStatusMarkStyle(client, next)}
        />
        <Choice<Prefs["statusGlyph"]>
          settingId="appearance.statusGlyph"
          label={t("settings.appearance.statusGlyph")}
          value={state.prefs.statusGlyph}
          picks={STATUS_GLYPHS.map((value) => ({
            value,
            label: t(value === "moon" ? "settings.appearance.statusGlyphMoon" : "settings.appearance.statusGlyphDots"),
          }))}
          onPick={(next) => pick("statusGlyph", next)}
        />
        <Toggle
          settingId="appearance.sessionWave"
          label={t("settings.appearance.sessionWave")}
          checked={state.prefs.sessionWave}
          onChange={(next) => pick("sessionWave", next)}
        />
      </Group>
    </>
  )
}
