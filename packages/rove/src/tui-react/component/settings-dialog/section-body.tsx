/** @jsxImportSource @opentui/react */
/**
 * Renders the active section component inside the TUI Settings body column.
 * Split out of `index.tsx` so the dialog shell stays focused on state, search, and key dispatch.
 */

import type { UsageSnapshotMap } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import type { SectionId } from "@sma1lboy/rove-client/settings/model.ts"
import type { EngineIntegrationStatus } from "@sma1lboy/rove-core/engine/integration-status.ts"
import type { LocaleId } from "@sma1lboy/rove-core/i18n/catalog.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import type { SectionCursorProps } from "./rows"
import { AutoRoutingSettingsSection } from "./sections-auto-routing"
import { EngineSettingsSection } from "./sections-engines"
import { GeneralSettingsSection } from "./sections-general"
import { KeybindingsSettingsSection } from "./sections-keybindings"
import { MarketplaceSettingsSection } from "./sections-marketplace"
import { DevSettingsSection, FeedbackSettingsSection } from "./sections-misc"
import { PluginSettingsSection } from "./sections-plugins"
import type { AppearanceSettings } from "./use-appearance-settings"
import type { AutoRoutingSettings } from "./use-auto-routing-settings"
import type { ClassifierSettings } from "./use-classifier-settings"
import type { useEngineSettings } from "./use-engine-settings"
import type { useFeedbackForm } from "./use-feedback-form"
import type { KeybindingEditor } from "./use-keybinding-editor"
import type { MarketplaceSection, PluginSettings, useAccountProbes } from "./use-section-data"
import type { SettingsPrefs } from "./use-settings-prefs"
import type { UpdateCheck } from "./use-update-check"

export type SettingsSectionBodyProps = SectionCursorProps & {
  section: SectionId
  prefs: SettingsPrefs
  appearance: AppearanceSettings
  currentLocale: LocaleId
  selectLanguage: (locale: LocaleId) => void
  updateCheck: UpdateCheck
  usage: UsageSnapshotMap | null
  engines: ReturnType<typeof useEngineSettings>
  engineStatuses: ReturnType<typeof useAccountProbes>
  toggleEngine: (v: VendorId) => void
  chooseDefault: (v: VendorId) => void
  integrations: readonly EngineIntegrationStatus[] | null
  needsHookInstall: readonly EngineIntegrationStatus[]
  hooksInstalled: readonly EngineIntegrationStatus[]
  onInstallHooks: () => void
  onUninstallHooks: () => void
  skillError: string | null
  onInstallSkill: () => void
  permissionBypass: boolean
  onTogglePermissionBypass: () => void
  autoRouting: AutoRoutingSettings
  classifier: ClassifierSettings
  plugins: PluginSettings
  marketplace: MarketplaceSection
  keyEditor: KeybindingEditor
  feedback: ReturnType<typeof useFeedbackForm>
  hasDaemon: boolean
  confirmReset: () => void
  confirmRestartDaemon: () => void
  reloadSettings: () => void
  reloadStatus: string
}

export function SettingsSectionBody(props: SettingsSectionBodyProps) {
  const cursorProps: SectionCursorProps = {
    level: props.level,
    bodyRow: props.bodyRow,
    setLevel: props.setLevel,
    setBodyRow: props.setBodyRow,
    rowRef: props.rowRef,
  }
  switch (props.section) {
    case "general":
      return (
        <GeneralSettingsSection
          {...cursorProps}
          prefs={props.prefs}
          appearance={props.appearance}
          currentLocale={props.currentLocale}
          selectLanguage={props.selectLanguage}
          updateCheck={props.updateCheck}
          usage={props.usage}
        />
      )
    case "engines":
      return (
        <EngineSettingsSection
          {...cursorProps}
          vendors={props.engines.engineList()}
          statuses={props.engineStatuses}
          isCustom={props.engines.isCustomEngine}
          engineProtocol={props.engines.engineProtocol}
          isEnabled={props.engines.isEngineEnabled}
          toggleEngine={props.toggleEngine}
          chooseDefault={props.chooseDefault}
          displayName={props.engines.engineName}
          renamedFrom={props.engines.engineRenamedFromName}
          commandText={props.engines.engineCommandText}
          hasCommandOverride={props.engines.engineHasCommandOverride}
          isDefaultEngine={(v) => props.engines.defaultEngine === v}
          editEngine={(v) => void props.engines.editEngine(v)}
          onAddEngine={() => void props.engines.addEngineFlow()}
          integrations={props.integrations}
          needsHookInstall={props.needsHookInstall}
          hooksInstalled={props.hooksInstalled}
          onInstallHooks={props.onInstallHooks}
          onUninstallHooks={props.onUninstallHooks}
          skillError={props.skillError}
          onInstallSkill={props.onInstallSkill}
          permissionBypass={props.permissionBypass}
          onTogglePermissionBypass={props.onTogglePermissionBypass}
        />
      )
    case "autoRouting":
      return (
        <AutoRoutingSettingsSection {...cursorProps} autoRouting={props.autoRouting} classifier={props.classifier} />
      )
    case "plugins":
      return (
        <PluginSettingsSection
          {...cursorProps}
          plugins={props.plugins.rows}
          toggle={props.plugins.toggle}
          editSetting={(id, key) => void props.plugins.editSetting(id, key)}
        />
      )
    case "marketplace":
      return (
        <MarketplaceSettingsSection
          {...cursorProps}
          rows={props.marketplace.rows}
          loading={props.marketplace.loading}
          offline={props.marketplace.offline}
          status={props.marketplace.status}
          install={(ref) => void props.marketplace.install(ref)}
        />
      )
    case "keys":
      return <KeybindingsSettingsSection {...cursorProps} prefs={props.prefs} editor={props.keyEditor} />
    case "feedback":
      return (
        <FeedbackSettingsSection
          {...cursorProps}
          title={props.feedback.title}
          setTitle={props.feedback.setTitle}
          body={props.feedback.body}
          setBody={props.feedback.setBody}
          status={props.feedback.status}
          statusWarn={props.feedback.statusWarn}
          onTitleSubmit={() => props.setBodyRow(1)}
          submit={() => props.feedback.send()}
        />
      )
    case "dev":
      return (
        <DevSettingsSection
          {...cursorProps}
          prefs={props.prefs}
          hasDaemon={props.hasDaemon}
          confirmReset={props.confirmReset}
          confirmRestartDaemon={props.confirmRestartDaemon}
          reloadSettings={props.reloadSettings}
          reloadStatus={props.reloadStatus}
        />
      )
  }
}
