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
  rowAt,
  rowIndex,
  sectionRows,
} from "@sma1lboy/rove-client/settings/model.ts"
import { engineListed } from "@sma1lboy/rove-core/engine/engine-health.ts"
import { enginesNeedingHookInstall, enginesWithHooksInstalled } from "@sma1lboy/rove-core/engine/integration-status.ts"
import { createStateCell } from "@sma1lboy/rove-core/lib/external-store.ts"
import { LOCALE_KEY } from "@sma1lboy/rove-core/lib/persisted-ui-prefs.ts"
import { PERMISSION_BYPASS_KEY } from "@sma1lboy/rove-core/state/permission-bypass.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/task.ts"
import { useEffect, useMemo, useRef, useState } from "react"
import { toggleKeyHints } from "../../../tui/lib/keyboard-hints"
import type { KVContext } from "../../context/kv"
import { useTheme } from "../../context/theme"
import { type LocaleId, currentLang, setLocaleLang, useT } from "../../i18n"
import { pageCloseBindings, useBindings } from "../../lib/keymap"
import { useAccessor } from "../../lib/use-accessor"
import { useCursorFollow } from "../../lib/use-cursor-follow"
import { useDialog, useDialogPaddingX } from "../../ui/dialog"
import { installSkillNow } from "../../workspace/skill-status"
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
import { useAutoRoutingSettings } from "./use-auto-routing-settings"
import { useClassifierSettings } from "./use-classifier-settings"
import { useEngineSettings } from "./use-engine-settings"
import { useFeedbackForm } from "./use-feedback-form"
import { useKeybindingEditor } from "./use-keybinding-editor"
import { useAccountProbes, useEngineIntegrations, useMarketplace, useModSettings } from "./use-section-data"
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
    setSkillError(installSkillNow())
    integrations.reprobe()
  }
  const autoRouting = useAutoRoutingSettings(props.kv, dialog, engines.engineList, engineStatuses)
  const classifier = useClassifierSettings(props.kv, dialog, section === "autoRouting")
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

  function bodyRowCount(): number {
    return bodyRows().length
  }

  function selectLanguage(locale: LocaleId): void {
    if (currentLang() === locale) return
    setLocaleLang(locale)
    props.kv.set(LOCALE_KEY, locale)
  }

  function currentEngineRow(): VendorId | null {
    if (section !== "engines" || level !== "body") return null
    const row = rowAt(bodyRows(), bodyRow)
    return row?.kind === "engine" ? row.vendor : null
  }

  const feedback = useFeedbackForm(() => setBodyRow(0))
  const editingFeedback = section === "feedback" && level === "body" && !search.active

  function feedbackFieldStep(delta: 1 | -1): void {
    const next = bodyRow + delta
    if (next < 0 || next > 2) {
      setLevel("sidebar")
      return
    }
    setBodyRow(next)
  }

  function enterBody(): void {
    if (level !== "sidebar" || bodyRowCount() === 0) return
    setLevel("body")
    setBodyRow(0)
  }

  function moveCursor(delta: number): void {
    if (level === "sidebar") {
      const next = (cursor + delta + SECTIONS.length) % SECTIONS.length
      setCursor(next)
      const nextSection = SECTIONS[next]
      if (nextSection) {
        setSection(nextSection.id)
        setBodyRow(0)
      }
      return
    }
    const len = bodyRowCount()
    if (len === 0) return
    setBodyRow((bodyRow + delta + len) % len)
  }

  function switchSection(id: SectionId): void {
    if (search.active) search.close()
    setSection(id)
    setCursor(SECTIONS.findIndex((s) => s.id === id))
    setBodyRow(0)
    setLevel("sidebar")
  }

  const rowActivators: { [K in SettingsRow["kind"]]: (row: Extract<SettingsRow, { kind: K }>) => void } = {
    appearance: (row) => appearance.open(row.setting),
    language: (row) => selectLanguage(row.locale),
    toast: () => prefs.toggleToast(),
    sound: () => prefs.toggleSound(),
    soundVolume: () => prefs.cycleSoundVolume(),
    crossTask: () => prefs.toggleCrossTask(),
    finishedAlerts: () => prefs.toggleFinishedAlerts(),
    keyHints: () => toggleKeyHints(props.kv),
    prefixTapPresentation: (row) => prefs.selectPrefixTapPresentation(row.presentation),
    updateChannel: () => prefs.cycleUpdateChannel(),
    updateNotify: () => prefs.toggleUpdateNotify(),
    updateCheck: () => updateCheck.press(),
    editorKind: () => prefs.cycleEditorKind(),
    editorCustom: () => void prefs.editEditorCustom(),
    worktreeBase: () => prefs.cycleWorktreeBase(),
    worktreeCustom: () => void prefs.editWorktreeCustom(),
    scrollbackRows: () => void prefs.editScrollbackRows(),
    tabStripHideSingle: () => prefs.cycleTabStripMode(),
    usageShow: () => prefs.cycleUsageShow(),
    sidebarRows: () => prefs.cycleSidebarRows(),
    sidebarArchiveOnLastTabClose: () => prefs.toggleArchiveOnLastTabClose(),
    engine: (row) => void engines.editEngine(row.vendor),
    engineAdd: () => void engines.addEngineFlow(),
    engineHooksInstall: () => void runHookInstall(),
    engineHooksUninstall: () => void runHookUninstall(),
    engineSkillInstall: () => runSkillInstall(),
    enginePermissionBypass: () => props.kv.set(PERMISSION_BYPASS_KEY, !permissionBypass()),
    autoRoutingTier: (row) => void autoRouting.edit(row.tier),
    autoRoutingClassifier: () => classifier.cycle(),
    autoRoutingClassifierEndpoint: () => void classifier.editEndpoint(),
    autoRoutingClassifierThreshold: () => void classifier.editThreshold(),
    autoRoutingClassifierKey: () => void classifier.editKey(),
    keybinding: (row) => keyEditor.record(row.bindingId),
    modToggle: (row) => mods.toggle(row.modId),
    modSetting: (row) => void mods.editSetting(row.modId, row.key),
    modInstall: (row) => void marketplace.install(row.ref),
    feedbackTitle: () => setBodyRow(0),
    feedbackBody: () => setBodyRow(1),
    feedbackSend: () => feedback.send(),
    devReset: () => void confirmResetState(dialog, props.kv, renderer),
    devRestartDaemon: () => void confirmRestartDaemon(dialog, props.orchestrator, renderer),
    devReloadSettings: () => setReloadStatus(reloadSettingsStatus(props.kv)),
    devRemoteProjects: () => prefs.toggleRemoteProjects(),
    devAutoStatus: () => prefs.toggleAutoStatus(),
    devDispatcher: () => prefs.toggleDispatcher(),
  }

  function currentKeyRow(): string | null {
    const row = level === "body" ? rowAt(bodyRows(), bodyRow) : undefined
    return row?.kind === "keybinding" ? row.bindingId : null
  }

  function activateBodyRow(): void {
    const row = rowAt(bodyRows(), bodyRow)
    if (!row) return
    ;(rowActivators[row.kind] as (row: SettingsRow) => void)(row)
  }

  useBindings(() => ({
    enabled: dialog.stack.length === 0 && !editingFeedback && !search.active,
    bindings: [
      { key: "/", cmd: search.open },
      { key: "down", cmd: () => moveCursor(1) },
      { key: "up", cmd: () => moveCursor(-1) },
      { key: "j", cmd: () => moveCursor(1) },
      { key: "k", cmd: () => moveCursor(-1) },
      { key: "tab", cmd: () => moveCursor(1) },
      { key: "right", cmd: enterBody },
      { key: "l", cmd: enterBody },
      { key: "left", cmd: () => setLevel("sidebar") },
      { key: "h", cmd: () => setLevel("sidebar") },
      {
        key: "return",
        cmd: () => {
          if (level === "sidebar") {
            enterBody()
            return
          }
          activateBodyRow()
        },
      },
      {
        key: "r",
        cmd: () => {
          const v = currentEngineRow()
          if (v) void engines.renameEngine(v)
        },
      },
      {
        key: "p",
        cmd: () => {
          const v = currentEngineRow()
          if (v) void engines.manageProfiles(v)
        },
      },
      {
        key: "x",
        cmd: () => {
          const v = currentEngineRow()
          if (v) engines.resetEngine(v)
          const id = currentKeyRow()
          if (id) keyEditor.unbind(id)
        },
      },
      {
        key: "backspace",
        cmd: () => {
          const id = currentKeyRow()
          if (id) keyEditor.reset(id)
        },
      },
      {
        key: "d",
        cmd: () => {
          const v = currentEngineRow()
          if (v) chooseDefault(v)
        },
      },
      {
        key: "space",
        cmd: () => {
          const v = currentEngineRow()
          if (v) toggleEngine(v)
        },
      },
    ],
  }))

  useBindings(() => ({
    enabled: editingFeedback,
    bindings: [
      { key: "tab", cmd: () => feedbackFieldStep(1) },
      { key: "shift+tab", cmd: () => feedbackFieldStep(-1) },
    ],
  }))
  useBindings(() => ({
    enabled: editingFeedback && bodyRow === 2,
    bindings: [{ key: "return", cmd: () => feedback.send() }],
  }))
  useBindings(() => ({
    enabled: dialog.stack.length === 0 && !search.active,
    bindings: pageCloseBindings(props.onClose).filter((b) => !editingFeedback || b.key !== "q"),
  }))

  const follow = useCursorFollow(search.showingResults ? search.cursor : level === "body" ? bodyRow : -1)

  const navHint = (
    <box paddingTop={0}>
      <text fg={theme.textMuted}>
        {search.active
          ? t("settings.nav.search")
          : editingFeedback
            ? t("settings.nav.feedback")
            : t(section === "keys" ? "settings.nav.keys" : "settings.nav.default")}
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
              autoRouting={autoRouting}
              classifier={classifier}
              mods={mods}
              marketplace={marketplace}
              keyEditor={keyEditor}
              feedback={feedback}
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
