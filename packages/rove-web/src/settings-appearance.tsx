import { type ReactNode, useEffect, useState } from "react"
import { chatSidebar, setChatSidebar } from "./chat-mode.ts"
import { t } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { type Mode, fontFamilyFor, resolveFontFamily, themeFor, themesFor } from "./prefs-theme.ts"
import { type PrefKey, type Prefs, choicesOf, setPref, usePrefs } from "./prefs.ts"
import { RAIL_GROUPS, RAIL_GROUP_LABEL, type RailGroup, railGroup, setRailGroup } from "./rail-group.ts"
import { ts } from "./settings-copy.ts"
import { FontSample, RunningTitleSample, StatusMarkSample, WorkingBorderSample } from "./settings-preview.tsx"
import { Choice, Group, IntRow, Row, Toggle } from "./settings-rows.tsx"
import { ThemeGallery } from "./settings-theme-gallery.tsx"
import { STATUS_MARKS, type StatusMarkStyle, setStatusMarkStyle, useStatusMarkStyle } from "./status-mark.ts"
import { useStore } from "./store.ts"
import { useMode } from "./task-colors.ts"
import { ThemePackageNotes } from "./theme-package/settings-errors.tsx"
import { Button } from "./ui/button.tsx"
import { Segmented } from "./ui/segmented.tsx"
import { SETTINGS_FONT_INPUT, SETTINGS_FONT_WRAP, SETTINGS_SEARCH_CLEAR } from "./ui/settings.ts"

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
  workingBorder: { flow: "appearance.borderFlow", still: "appearance.borderStill" },
  runningTitle: { shimmer: "appearance.titleShimmer", still: "appearance.titleStill" },
}

const STATUS_MARK_LABEL: Record<StatusMarkStyle, string> = {
  engine: "settings.appearance.statusMarkEngine",
  both: "settings.appearance.statusMarkBoth",
  dots: "settings.appearance.statusMarkDots",
}

const STATUS_GLYPHS: readonly Prefs["statusGlyph"][] = ["dots", "moon"]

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
  const [draft, setDraft] = useState(saved)
  useEffect(() => setDraft(saved), [saved])
  const commit = (raw: string) => {
    const next = raw.trim()
    if (next !== saved) void setPref(props.client, props.prefKey, next)
    else setDraft(saved)
  }
  const effective = resolveFontFamily(draft, props.themeFont)
  return (
    <Row
      settingId={props.settingId}
      label={props.label}
      hint={props.hint}
      sample={<FontSample kind={props.kind} family={effective} />}
    >
      <div className={SETTINGS_FONT_WRAP}>
        <input
          className={SETTINGS_FONT_INPUT}
          value={draft}
          spellCheck={false}
          autoComplete="off"
          placeholder={props.placeholder}
          aria-label={props.label}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => commit(draft)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault()
              e.currentTarget.blur()
            } else if (e.key === "Escape" && draft !== saved) {
              e.stopPropagation()
              setDraft(saved)
            }
          }}
        />
        {draft.length > 0 && (
          <Button
            variant="row"
            className={SETTINGS_SEARCH_CLEAR}
            aria-label={t("settings.appearance.fontClear")}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setDraft("")
              commit("")
            }}
          >
            ×
          </Button>
        )}
      </div>
    </Row>
  )
}

function SizeRow(props: { client: AppModel["client"]; prefKey: "termFontSize" | "uiFontSize"; hint: string }) {
  const state = usePrefs()
  const range = state.options[props.prefKey]
  const bounds = range && "min" in range ? range : { min: 9, max: 32 }
  return (
    <IntRow
      live
      settingId={`appearance.${props.prefKey}`}
      label={t(`settings.appearance.${props.prefKey}`)}
      hint={props.hint}
      value={state.prefs[props.prefKey]}
      min={bounds.min}
      max={bounds.max}
      onCommit={(px) => void setPref(props.client, props.prefKey, px)}
    />
  )
}

export function AppearanceSection({ model }: { model: AppModel }) {
  const { client } = model
  const state = usePrefs()
  const grouping = useStore(railGroup)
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
        <SizeRow client={client} prefKey="termFontSize" hint={t("settings.appearance.termFontSizeNote")} />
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
        {choice(
          "workingBorder",
          "general.workingBorder",
          t("settings.appearance.workingBorderNote"),
          <WorkingBorderSample />,
        )}
        {choice("runningTitle", "general.runningTitle", undefined, <RunningTitleSample />)}
        {choice("splitStyle", "general.splitStyle")}
        {choice("railFold", "general.railFold", ts("general.railFoldHint"))}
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
          hint={t("settings.appearance.sessionWaveNote")}
          checked={state.prefs.sessionWave}
          onChange={(next) => pick("sessionWave", next)}
        />
      </Group>
    </>
  )
}
