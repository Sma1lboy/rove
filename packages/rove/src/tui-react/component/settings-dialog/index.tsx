/** @jsxImportSource @opentui/react */

import { TextAttributes } from "@opentui/core"
import { useRenderer } from "@opentui/react"
import {
  RemoteOrchestrator,
  type RoveOrchestrator,
  type UsageSnapshotMap,
} from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import {
  type NavLevel,
  SECTIONS,
  type SectionId,
  type SettingsRow,
  type SettingsRowsInput,
  rowIndex,
  sectionRows,
} from "@sma1lboy/rove-client/settings/model.ts"
import type { ConnectorHealthMap } from "@sma1lboy/rove-core/connectors/health.ts"
import { engineListed } from "@sma1lboy/rove-core/engine/routing/engine-health.ts"
import {
  enginesNeedingHookInstall,
  enginesWithHooksInstalled,
} from "@sma1lboy/rove-core/engine/routing/integration-status.ts"
import { createStateCell } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import { LOCALE_KEY } from "@sma1lboy/rove-core/lib/node/persisted-ui-prefs.ts"
import { installSkillErrors } from "@sma1lboy/rove-core/lib/node/skill-install.ts"
import { PERMISSION_BYPASS_KEY } from "@sma1lboy/rove-core/state/prefs/permission-bypass.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/task.ts"
import { useEffect, useMemo, useRef, useState } from "react"
import type { KVContext } from "../../context/kv"
import { useTheme } from "../../context/theme"
import { type LocaleId, currentLang, setLocaleLang, useT } from "../../i18n"
import { useAccessor } from "../../lib/use-accessor"
import { useCursorFollow } from "../../lib/use-cursor-follow"
import { useDialog, useDialogPaddingX } from "../../ui/dialog"
import {
  confirmResetState,
  confirmRestartDaemon,
  hasRestartableDaemon,
  installEngineHooks,
  reloadSettingsStatus,
  uninstallEngineHooks,
} from "./actions"
import { SettingsSearchBar, SettingsSearchResults } from "./search-results"
import { SettingsSectionBody } from "./section-body"
import { SettingsSectionSidebar } from "./sections-general"
import { useAppearanceSettings } from "./use-appearance-settings"
import { useEngineSettings } from "./use-engine-settings"
import { useFeedbackForm } from "./use-feedback-form"
import { useKeybindingEditor } from "./use-keybinding-editor"
import { useAccountProbes, useEngineIntegrations, useMarketplace, useModSettings } from "./use-section-data"
import { useSettingsDialogBindings } from "./use-settings-bindings"
import { useSettingsPrefs } from "./use-settings-prefs"
import { useSettingsSearch } from "./use-settings-search"
import { useUpdateCheck } from "./use-update-check"

export type SettingsDialogProps = {
  kv: KVContext
  orchestrator?: RoveOrchestrator
  initialSection?: SectionId
  onCheckUpdate?: () => void
  onClose: () => void
}

const EMPTY_USAGE_SIGNAL = createStateCell<UsageSnapshotMap | null>(null)
const NO_CONNECTORS = createStateCell<unknown>(null)

export function SettingsDialog(props: SettingsDialogProps) {
  const dialog = useDialog()
  const themeCtx = useTheme()
  const renderer = useRenderer()
  const { theme } = themeCtx
  const t = useT()
  const padX = useDialogPaddingX()
  const [level, setLevel] = useState<NavLevel>("sidebar")
  const [section, setSection] = useState<SectionId>(props.initialSection ?? "general")
  const [cursor, setCursor] = useState(() =>
    Math.max(
      0,
      SECTIONS.findIndex((s) => s.id === section),
    ),
  )
  const [bodyRow, setBodyRow] = useState(0)
  const [reloadStatus, setReloadStatus] = useState("")
  const hasDaemon = hasRestartableDaemon(props.orchestrator)
  const remote = props.orchestrator instanceof RemoteOrchestrator ? props.orchestrator : null
  const prefs = useSettingsPrefs(props.kv, dialog)
  const permissionBypass = () => props.kv.get(PERMISSION_BYPASS_KEY, true) !== false
  const updateCheck = useUpdateCheck(prefs.updateChannel(), props.onCheckUpdate)
  const appearance = useAppearanceSettings(props.kv, dialog, prefs)
  const engines = useEngineSettings(props.kv, dialog, (max) => setBodyRow((r) => Math.max(0, Math.min(r, max))))
  const usage = useAccessor(remote ? remote.usageSnapshotSignal() : EMPTY_USAGE_SIGNAL)
  const connectors = useAccessor(remote ? remote.rawChannelSignal("connectors") : NO_CONNECTORS)

  const engineStatuses = useAccountProbes(section, engines.engineList())
  const engineList = engines
    .engineList()
    .filter((v) =>
      engineListed(
        engineStatuses?.find((s) => s.vendor === v)?.binary.found,
        engines.isCustomEngine(v) || engines.engineHasCommandOverride(v),
        engines.defaultEngine === v,
      ),
    )
  const startable = (v: VendorId) => engineStatuses?.find((s) => s.vendor === v)?.binary.found !== false
  const toggleEngine = (v: VendorId) => {
    if (startable(v)) engines.toggleEngineEnabled(v, engineList)
  }
  const chooseDefault = (v: VendorId) => {
    if (startable(v)) engines.chooseDefaultEngine(v)
  }
  const integrations = useEngineIntegrations(section, engines.engineList())
  const needsHookInstall = enginesNeedingHookInstall(integrations.rows ?? [])
  const hooksInstalled = enginesWithHooksInstalled(integrations.rows ?? [])
  async function runHookInstall(): Promise<void> {
    await installEngineHooks()
    integrations.reprobe()
  }
  async function runHookUninstall(): Promise<void> {
    await uninstallEngineHooks()
    integrations.reprobe()
  }
  const [skillError, setSkillError] = useState<string | null>(null)
  function runSkillInstall(): void {
    setSkillError(installSkillErrors())
    integrations.reprobe()
  }
  const keyEditor = useKeybindingEditor()
  const mods = useModSettings(section, dialog)
  const marketplace = useMarketplace(section, dialog, mods)

  const rowsInput = useMemo<SettingsRowsInput>(
    () => ({
      engineList,
      mods: mods.rows.map((p) => ({ id: p.id, settingKeys: p.settings.map((s) => s.key) })),
      marketplace: marketplace.rows.map((r) => r.ref),
      hasDaemon,
    }),
    [engineList, mods.rows, marketplace.rows, hasDaemon],
  )

  const search = useSettingsSearch({
    enabled: dialog.stack.length === 0,
    rowsInput,
    engineName: engines.engineName,
    section,
    setSection,
    setCursor,
    setLevel,
    setBodyRow,
    onClosePage: props.onClose,
  })

  function bodyRows(): SettingsRow[] {
    return sectionRows(section, rowsInput)
  }

  const rows = bodyRows()
  const rowIds = rows.map((row) => row.id).join("\n")
  const shown = useRef({ section, rows })
  // biome-ignore lint/correctness/useExhaustiveDependencies: rowIds is the content of rows, which is a new array each render
  useEffect(() => {
    const before = shown.current
    shown.current = { section, rows }
    if (before.section !== section) return
    setBodyRow((at) => {
      const next = rowIndex(rows, before.rows[at]?.id ?? "")
      return next < 0 ? at : next
    })
  }, [section, rowIds])

  function selectLanguage(locale: LocaleId): void {
    if (currentLang() === locale) return
    setLocaleLang(locale)
    props.kv.set(LOCALE_KEY, locale)
  }

  const feedback = useFeedbackForm(() => setBodyRow(0))
  const editingFeedback = section === "feedback" && level === "body" && !search.active

  function switchSection(id: SectionId): void {
    if (search.active) search.close()
    setSection(id)
    setCursor(SECTIONS.findIndex((s) => s.id === id))
    setBodyRow(0)
    setLevel("sidebar")
  }

  useSettingsDialogBindings({
    kv: props.kv,
    orchestrator: props.orchestrator,
    dialog,
    renderer,
    level,
    setLevel,
    section,
    setSection,
    cursor,
    setCursor,
    bodyRow,
    setBodyRow,
    bodyRows,
    editingFeedback,
    search,
    prefs,
    appearance,
    updateCheck,
    engines,
    keyEditor,
    mods,
    marketplace,
    feedback,
    selectLanguage,
    toggleEngine,
    chooseDefault,
    runHookInstall,
    runHookUninstall,
    runSkillInstall,
    permissionBypass,
    setReloadStatus,
    onClose: props.onClose,
  })

  const follow = useCursorFollow(search.showingResults ? search.cursor : level === "body" ? bodyRow : -1)

  const navHint = (
    <box paddingTop={0}>
      <text fg={theme.textMuted}>
        {search.active
          ? t("settings.nav.search")
          : editingFeedback
            ? t("settings.nav.feedback")
            : keyEditor.recording
              ? t("settings.nav.recording")
              : section === "keys"
                ? t("settings.nav.keys")
                : t(rows.length === 0 ? "settings.nav.readOnly" : "settings.nav.default")}
      </text>
    </box>
  )
  const header = (
    <box paddingLeft={padX} paddingRight={padX} paddingBottom={1} gap={1} flexShrink={0}>
      <box flexDirection="row" justifyContent="space-between">
        <text attributes={TextAttributes.BOLD} fg={theme.text}>
          {t("settings.title")}
        </text>
        <text fg={theme.textMuted} onMouseUp={() => props.onClose()}>
          {t("settings.esc")}
        </text>
      </box>
      <SettingsSearchBar active={search.active} query={search.query} onOpen={search.open} onInput={search.onInput} />
    </box>
  )
  const body = (
    <box paddingLeft={padX} paddingRight={padX} paddingBottom={1} gap={1}>
      <box flexDirection="row" gap={2}>
        <SettingsSectionSidebar level={search.active ? "body" : level} cursor={cursor} switchSection={switchSection} />
        <box flexGrow={1} flexShrink={1} flexDirection="column" gap={1}>
          {search.showingResults ? (
            <SettingsSearchResults
              query={search.query}
              results={search.results}
              cursor={search.cursor}
              rowRef={follow.rowRef}
              onPick={search.jumpTo}
            />
          ) : (
            <SettingsSectionBody
              section={section}
              level={level}
              bodyRow={bodyRow}
              setLevel={setLevel}
              setBodyRow={setBodyRow}
              rowRef={follow.rowRef}
              prefs={prefs}
              appearance={appearance}
              currentLocale={currentLang()}
              selectLanguage={selectLanguage}
              updateCheck={updateCheck}
              usage={usage}
              engines={engines}
              engineList={engineList}
              engineStatuses={engineStatuses}
              toggleEngine={toggleEngine}
              chooseDefault={chooseDefault}
              integrations={integrations.rows}
              needsHookInstall={needsHookInstall}
              hooksInstalled={hooksInstalled}
              onInstallHooks={() => void runHookInstall()}
              onUninstallHooks={() => void runHookUninstall()}
              skillError={skillError}
              onInstallSkill={runSkillInstall}
              permissionBypass={permissionBypass()}
              onTogglePermissionBypass={() => props.kv.set(PERMISSION_BYPASS_KEY, !permissionBypass())}
              mods={mods}
              marketplace={marketplace}
              keyEditor={keyEditor}
              feedback={feedback}
              connectors={(connectors as { health?: ConnectorHealthMap } | null)?.health ?? null}
              hasDaemon={hasDaemon}
              confirmReset={() => void confirmResetState(dialog, props.kv, renderer)}
              confirmRestartDaemon={() => void confirmRestartDaemon(dialog, props.orchestrator, renderer)}
              reloadSettings={() => setReloadStatus(reloadSettingsStatus(props.kv))}
              reloadStatus={reloadStatus}
            />
          )}
        </box>
      </box>
    </box>
  )

  return (
    <box flexDirection="column" flexGrow={1}>
      {header}
      <scrollbox
        ref={follow.scrollRef}
        flexGrow={1}
        flexShrink={1}
        flexBasis={0}
        verticalScrollbarOptions={{ trackOptions: { foregroundColor: "transparent" } }}
      >
        {body}
      </scrollbox>
      <box paddingLeft={padX} paddingRight={padX}>
        {navHint}
      </box>
    </box>
  )
}
