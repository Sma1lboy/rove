import type { useRenderer } from "@opentui/react"
import type { RoveOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import {
  type NavLevel,
  SECTIONS,
  type SectionId,
  type SettingsRow,
  rowAt,
} from "@sma1lboy/rove-client/settings/model.ts"
import { PERMISSION_BYPASS_KEY } from "@sma1lboy/rove-core/state/prefs/permission-bypass.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/task.ts"
import { toggleKeyHints } from "../../../tui/lib/keyboard-hints"
import type { KVContext } from "../../context/kv"
import type { LocaleId } from "../../i18n"
import { pageCloseBindings, useBindings } from "../../lib/keymap"
import type { DialogContext } from "../../ui/dialog"
import { confirmResetState, confirmRestartDaemon, reloadSettingsStatus } from "./actions"
import type { useAppearanceSettings } from "./use-appearance-settings"
import type { useAutoRoutingSettings } from "./use-auto-routing-settings"
import type { useClassifierSettings } from "./use-classifier-settings"
import type { useEngineSettings } from "./use-engine-settings"
import type { useFeedbackForm } from "./use-feedback-form"
import type { useKeybindingEditor } from "./use-keybinding-editor"
import type { useMarketplace, useModSettings } from "./use-section-data"
import type { SettingsPrefs } from "./use-settings-prefs"
import type { useSettingsSearch } from "./use-settings-search"
import type { useUpdateCheck } from "./use-update-check"

export interface SettingsDialogBindingsArgs {
  readonly kv: KVContext
  readonly orchestrator?: RoveOrchestrator
  readonly dialog: DialogContext
  readonly renderer: ReturnType<typeof useRenderer>
  readonly level: NavLevel
  readonly setLevel: (level: NavLevel) => void
  readonly section: SectionId
  readonly setSection: (section: SectionId) => void
  readonly cursor: number
  readonly setCursor: (cursor: number) => void
  readonly bodyRow: number
  readonly setBodyRow: (row: number) => void
  readonly bodyRows: () => SettingsRow[]
  readonly editingFeedback: boolean
  readonly search: ReturnType<typeof useSettingsSearch>
  readonly prefs: SettingsPrefs
  readonly appearance: ReturnType<typeof useAppearanceSettings>
  readonly updateCheck: ReturnType<typeof useUpdateCheck>
  readonly engines: ReturnType<typeof useEngineSettings>
  readonly autoRouting: ReturnType<typeof useAutoRoutingSettings>
  readonly classifier: ReturnType<typeof useClassifierSettings>
  readonly keyEditor: ReturnType<typeof useKeybindingEditor>
  readonly mods: ReturnType<typeof useModSettings>
  readonly marketplace: ReturnType<typeof useMarketplace>
  readonly feedback: ReturnType<typeof useFeedbackForm>
  readonly selectLanguage: (locale: LocaleId) => void
  readonly toggleEngine: (vendor: VendorId) => void
  readonly chooseDefault: (vendor: VendorId) => void
  readonly runHookInstall: () => Promise<void>
  readonly runHookUninstall: () => Promise<void>
  readonly runSkillInstall: () => void
  readonly permissionBypass: () => boolean
  readonly setReloadStatus: (status: string) => void
  readonly onClose: () => void
}

function buildRowActivators(args: SettingsDialogBindingsArgs): {
  [K in SettingsRow["kind"]]: (row: Extract<SettingsRow, { kind: K }>) => void
} {
  const { kv, dialog, renderer, prefs, appearance, updateCheck, engines, autoRouting, classifier, keyEditor } = args
  return {
    appearance: (row) => appearance.open(row.setting),
    language: (row) => args.selectLanguage(row.locale),
    toast: () => prefs.toggleToast(),
    sound: () => prefs.toggleSound(),
    soundVolume: () => prefs.cycleSoundVolume(),
    crossTask: () => prefs.toggleCrossTask(),
    finishedAlerts: () => prefs.toggleFinishedAlerts(),
    keyHints: () => toggleKeyHints(kv),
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
    engineHooksInstall: () => void args.runHookInstall(),
    engineHooksUninstall: () => void args.runHookUninstall(),
    engineSkillInstall: () => args.runSkillInstall(),
    enginePermissionBypass: () => kv.set(PERMISSION_BYPASS_KEY, !args.permissionBypass()),
    autoRoutingTier: (row) => void autoRouting.edit(row.tier),
    autoRoutingClassifier: () => classifier.cycle(),
    autoRoutingClassifierEndpoint: () => void classifier.editEndpoint(),
    autoRoutingClassifierThreshold: () => void classifier.editThreshold(),
    autoRoutingClassifierKey: () => void classifier.editKey(),
    keybinding: (row) => keyEditor.record(row.bindingId),
    modToggle: (row) => args.mods.toggle(row.modId),
    modSetting: (row) => void args.mods.editSetting(row.modId, row.key),
    modInstall: (row) => void args.marketplace.install(row.ref),
    feedbackTitle: () => args.setBodyRow(0),
    feedbackBody: () => args.setBodyRow(1),
    feedbackSend: () => args.feedback.send(),
    devReset: () => void confirmResetState(dialog, kv, renderer),
    devRestartDaemon: () => void confirmRestartDaemon(dialog, args.orchestrator, renderer),
    devReloadSettings: () => args.setReloadStatus(reloadSettingsStatus(kv)),
    devRemoteProjects: () => prefs.toggleRemoteProjects(),
    devAutoStatus: () => prefs.toggleAutoStatus(),
    devDispatcher: () => prefs.toggleDispatcher(),
  }
}

export function useSettingsDialogBindings(args: SettingsDialogBindingsArgs): void {
  const { dialog, level, setLevel, section, setSection, cursor, setCursor, bodyRow, setBodyRow, bodyRows } = args
  const { editingFeedback, search, engines, keyEditor, feedback } = args
  const rowActivators = buildRowActivators(args)

  function currentEngineRow(): VendorId | null {
    if (section !== "engines" || level !== "body") return null
    const row = rowAt(bodyRows(), bodyRow)
    return row?.kind === "engine" ? row.vendor : null
  }

  function currentKeyRow(): string | null {
    const row = level === "body" ? rowAt(bodyRows(), bodyRow) : undefined
    return row?.kind === "keybinding" ? row.bindingId : null
  }

  function feedbackFieldStep(delta: 1 | -1): void {
    const next = bodyRow + delta
    if (next < 0 || next > 2) {
      setLevel("sidebar")
      return
    }
    setBodyRow(next)
  }

  function enterBody(): void {
    if (level !== "sidebar" || bodyRows().length === 0) return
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
    const len = bodyRows().length
    if (len === 0) return
    setBodyRow((bodyRow + delta + len) % len)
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
          const row = rowAt(bodyRows(), bodyRow)
          if (row) (rowActivators[row.kind] as (r: SettingsRow) => void)(row)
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
          if (v) args.chooseDefault(v)
        },
      },
      {
        key: "space",
        cmd: () => {
          const v = currentEngineRow()
          if (v) args.toggleEngine(v)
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
    bindings: pageCloseBindings(args.onClose).filter((b) => !editingFeedback || b.key !== "q"),
  }))
}
