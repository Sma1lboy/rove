/** @jsxImportSource @opentui/react */

import { TextAttributes } from "@opentui/core"
import { attachmentLabel } from "@sma1lboy/rove-core/lib/attachments.ts"
import { DEFAULT_BASE_REF } from "@sma1lboy/rove-core/worktree/git-snapshot.ts"
import { type DialogTab, splitRepoRow } from "../../../tui/component/new-task-dialog/state"
import { effortLabel } from "../../../tui/lib/effort-glyph"
import { useTheme } from "../../context/theme"
import { useT } from "../../i18n"
import { useTerminalSize } from "../../lib/use-terminal-size"
import { useDialogPaddingX } from "../../ui/dialog"
import { DialogBody } from "../../ui/dialog-body"
import {
  ChipButton,
  ChipRow,
  DialogActions,
  DialogField,
  DialogFooter,
  DialogHeader,
  DialogSection,
} from "../../ui/dialog-parts"
import { INPUT_SCROLL } from "../../ui/input-scroll"
import { CelestialPlate, PLATE_ROWS } from "../celestial-plate"
import { EngineHookReadiness } from "../engine-hook-readiness"
import { FailureHint } from "../failure-hint"
import { ModelSection } from "../model-field"
import { AdoptTab } from "./tab-adopt"
import { CloneTab } from "./tab-clone"
import { ExistingTab } from "./tab-existing"
import { type NewTaskDialogProps, useNewTaskViewModel } from "./view-model"

export type { NewTaskDialogProps } from "./view-model"

const TAB_ORDER: readonly DialogTab[] = ["existing", "clone", "adopt"]

export function NewTaskDialogView(props: NewTaskDialogProps) {
  const { theme } = useTheme()
  const t = useT()
  const padX = useDialogPaddingX()
  const vm = useNewTaskViewModel(props)
  const pickerOpen = vm.field !== "prompt" && vm.field !== "confirm"
  const plateFits = useTerminalSize().height >= PLATE_ROWS + (pickerOpen ? 27 : 19)

  const tabLabel: Record<DialogTab, string> = {
    existing: t("newTask.tabs.existing"),
    clone: t("newTask.tabs.clone"),
    adopt: t("newTask.tabs.adopt"),
  }

  const composer = vm.tab === "existing"
  const shown = (field: string) => !composer || vm.field === field

  const modeSection = shown("tabs") ? (
    <DialogSection
      label={t("newTask.field.mode")}
      focused={vm.field === "tabs"}
      hint={t("newTask.hint.modeCycle")}
      onPress={() => vm.setField("tabs")}
    >
      <ChipRow
        choices={TAB_ORDER}
        selected={vm.tab}
        display={(tabId) => tabLabel[tabId]}
        onPick={(tabId) => vm.switchToTab(tabId)}
      />
    </DialogSection>
  ) : null
  const engineSection = shown("engine") ? (
    <DialogSection
      label={t("newTask.field.engine")}
      focused={vm.field === "engine"}
      hint={t("newTask.hint.engineCycle")}
      onPress={() => vm.setField("engine")}
    >
      <ChipRow
        choices={vm.vendors}
        selected={vm.vendor}
        onPick={(vendor) => {
          vm.setVendor(vendor)
          vm.setField("engine")
        }}
      />
    </DialogSection>
  ) : null
  const modelSection =
    vm.modelVisible && shown("model") ? (
      <ModelSection
        field={vm.modelField}
        focused={vm.field === "model"}
        onFocus={() => vm.setField("model")}
        onSubmit={() => vm.advanceFrom("model")}
      />
    ) : null
  const effortText = (choice: string) =>
    choice === "" ? t("tasks.changeEngine.noEffort") : effortLabel(vm.effortChoices.slice(1), choice)
  const effortSection =
    vm.effortChoices.length > 0 && shown("effort") ? (
      <DialogSection
        label={t("newTask.field.effort")}
        focused={vm.field === "effort"}
        hint="←/→"
        onPress={() => vm.setField("effort")}
      >
        <ChipRow
          choices={vm.effortChoices}
          selected={vm.effort}
          display={effortText}
          onPick={(choice) => {
            vm.setEffort(choice)
            vm.setField("effort")
          }}
        />
      </DialogSection>
    ) : null
  const profileText = (choice: string) => (choice === "" ? t("newTask.profileDefault") : choice)
  const profileSection =
    vm.profileChoices.length > 0 && shown("profile") ? (
      <DialogSection
        label={t("newTask.field.profile")}
        focused={vm.field === "profile"}
        hint="←/→"
        onPress={() => vm.setField("profile")}
      >
        <ChipRow
          choices={vm.profileChoices}
          selected={vm.profile}
          display={profileText}
          onPick={(choice) => {
            vm.setProfile(choice)
            vm.setField("profile")
          }}
        />
      </DialogSection>
    ) : null
  const error = vm.submitError ? (
    <box>
      <text fg={theme.error} wrapMode="word" flexShrink={0}>
        ※ {vm.submitError}
      </text>
      <FailureHint hint={t("newTask.retryHint")} />
    </box>
  ) : null
  const legend = (
    <DialogFooter paddingBottom={0}>
      {t("newTask.legend", {
        enter: t(
          vm.field === "confirm" || vm.field === "prompt"
            ? "newTask.enterCreate"
            : vm.field === "extras" || vm.field === "adoptFilter"
              ? "newTask.enterSelect"
              : "newTask.enterNext",
        ),
      })}
    </DialogFooter>
  )
  const create = (
    <DialogActions
      paddingTop={0}
      paddingBottom={composer && !(vm.intent === "project" && vm.canOpenProject) ? 0 : 1}
      label={vm.cloneInFlight ? t("newTask.button.cloning") : t("newTask.button.create")}
      focused={vm.field === "confirm"}
      onPress={() => vm.commit()}
    />
  )

  if (composer) {
    const project = vm.intent === "project" && vm.canOpenProject
    const chip = (field: Parameters<typeof vm.setField>[0], label: string) => (
      <ChipButton label={label} selected={vm.field === field} tone="text" onPress={() => vm.setField(field)} />
    )
    return (
      <box paddingLeft={padX} paddingRight={padX} paddingBottom={1} gap={0} flexGrow={1} overflow="hidden">
        <box flexGrow={1} flexShrink={1} minHeight={0} justifyContent="center" alignItems="center" overflow="hidden">
          {plateFits ? <CelestialPlate /> : null}
          <text fg={theme.primary} attributes={TextAttributes.BOLD} wrapMode="none">
            {t("newTask.title")}
          </text>
          <text fg={theme.textMuted} wrapMode="word">
            {t("newTask.hero")}
          </text>
        </box>
        {modeSection}
        {engineSection}
        <EngineHookReadiness vendor={vm.vendor} />
        {modelSection}
        {effortSection}
        {profileSection}
        <ExistingTab vm={vm} only />
        {project ? null : (
          <DialogField focused={vm.field === "prompt"}>
            <input
              {...INPUT_SCROLL}
              value={vm.prompt}
              placeholder={t("newTask.placeholder.prompt")}
              focused={vm.field === "prompt"}
              onMouseUp={() => vm.setField("prompt")}
              onInput={(v: string) => vm.setPrompt(v)}
              onSubmit={() => vm.commitExisting()}
            />
            {vm.attachments.length > 0 ? (
              <box flexDirection="row" columnGap={2} flexWrap="wrap" flexShrink={0}>
                {vm.attachments.map((path, i) => (
                  <text
                    key={path}
                    fg={theme.primary}
                    wrapMode="none"
                    flexShrink={0}
                    onMouseUp={() => vm.removeAttachment(path)}
                  >
                    {attachmentLabel(path, i)}
                  </text>
                ))}
              </box>
            ) : null}
            <box height={2} flexShrink={0} />
            {create}
          </DialogField>
        )}
        <box flexDirection="row" flexWrap="wrap" justifyContent="space-between" columnGap={1} flexShrink={0}>
          <box flexDirection="row" columnGap={1} flexShrink={0}>
            {chip("repo", vm.noFolder ? t("newTask.chooseFolder") : splitRepoRow(vm.repo.trim()).base)}
            {vm.extraCandidates.length > 0 && !project && !vm.noFolder
              ? chip("extras", vm.extraPicked.length > 0 ? `+${vm.extraPicked.length}` : "+")
              : null}
            {vm.canOpenProject ? chip("intent", t(project ? "newTask.chipProject" : "newTask.chipWorktree")) : null}
            {project || vm.noFolder ? null : chip("baseRef", vm.baseRef.trim() || DEFAULT_BASE_REF)}
          </box>
          <box flexDirection="row" columnGap={1} flexShrink={0}>
            {chip("engine", vm.vendor)}
            {vm.modelVisible
              ? chip("model", vm.modelField.value.trim() || t("tasks.engineModel.label").toLowerCase())
              : null}
            {vm.effortChoices.length > 0
              ? chip("effort", vm.effort === "" ? t("newTask.field.effort").toLowerCase() : effortText(vm.effort))
              : null}
            {vm.profileChoices.length > 0
              ? chip("profile", vm.profile === "" ? t("newTask.field.profile").toLowerCase() : vm.profile)
              : null}
            {chip("tabs", "⋯")}
          </box>
        </box>
        {project ? create : null}
        {error}
        {legend}
      </box>
    )
  }

  return (
    <box paddingLeft={padX} paddingRight={padX} gap={0} flexShrink={1} overflow="hidden">
      <box flexShrink={0}>
        <DialogHeader title={t("newTask.title")} onClose={() => props.onCancel()} />
      </box>
      <DialogBody>
        {modeSection}
        {engineSection}
        <EngineHookReadiness vendor={vm.vendor} />
        {modelSection}
        {effortSection}
        {profileSection}
        {vm.tab === "clone" ? <CloneTab vm={vm} /> : null}
        {vm.tab === "adopt" ? <AdoptTab vm={vm} /> : null}
      </DialogBody>
      {error}
      {legend}
      {create}
    </box>
  )
}
