/** @jsxImportSource @opentui/react */

import { TextAttributes } from "@opentui/core"
import { engineEntry } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { engineDisplayName } from "@sma1lboy/rove-core/engine/session/interactive-command.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { useState } from "react"
import type { PickerWindow } from "../../tui/component/new-task-dialog/state"
import { clampCursor, pickerVisibleRows } from "../../tui/component/new-task-dialog/state"
import { effortLabel } from "../../tui/lib/effort-glyph"
import { useTheme } from "../context/theme"
import { useT } from "../i18n"
import { useBindings } from "../lib/keymap"
import { useTerminalSize } from "../lib/use-terminal-size"
import { type DialogContext, showDialog, useDialog, useDialogPaddingX } from "../ui/dialog"
import { ChipRow, DialogSection } from "../ui/dialog-parts"
import { ModelSection, engineAcceptsModel, useModelField } from "./model-field"
import { PickerList } from "./new-task-dialog/picker-list"

export type EnginePickResult = {
  readonly vendor: VendorId
  readonly effort?: string
  readonly model?: string
}

const NO_EFFORT = ""

function effortLevelsOf(vendor: VendorId): readonly string[] {
  return engineEntry(vendor).effortLevels ?? []
}

function seedEffort(vendor: VendorId, current: string | undefined): string {
  const trimmed = current?.trim()
  return trimmed && effortLevelsOf(vendor).includes(trimmed) ? trimmed : NO_EFFORT
}

export function EnginePickerDialogView(props: {
  engines: readonly VendorId[]
  current: VendorId
  currentEffort?: string
  currentModel?: string
  onSubmit: (value: EnginePickResult) => void
  onCancel: () => void
}) {
  const dialog = useDialog()
  const { theme } = useTheme()
  const t = useT()
  const padX = useDialogPaddingX()
  const { engines } = props

  const [cursor, setCursor] = useState(() => Math.max(0, engines.indexOf(props.current)))
  const [effort, setEffort] = useState(() => seedEffort(props.current, props.currentEffort))
  const [field, setField] = useState<"engine" | "model">("engine")

  const window: PickerWindow = { items: [...engines], start: 0, total: engines.length }

  const cursorEngine = engines[cursor] ?? props.current
  const levels = effortLevelsOf(cursorEngine)
  const effortChoices = levels.length > 0 ? [NO_EFFORT, ...levels] : []
  const modelRow = engineAcceptsModel(cursorEngine)
  const model = useModelField({
    vendor: cursorEngine,
    pickerRows: pickerVisibleRows(useTerminalSize().height),
    initial: props.currentModel,
    initialVendor: props.current,
  })
  const modelFocused = modelRow && field === "model"

  function move(delta: 1 | -1): void {
    setCursor((c) => {
      const next = clampCursor(c + delta, engines.length)
      setEffort((e) => seedEffort(engines[next] ?? props.current, e))
      return next
    })
  }

  function stepEffort(delta: 1 | -1): void {
    if (effortChoices.length === 0) return
    const i = effortChoices.indexOf(effort)
    setEffort(effortChoices[clampCursor((i < 0 ? 0 : i) + delta, effortChoices.length)] ?? NO_EFFORT)
  }

  function commit(engine: VendorId): void {
    const applicable = effortLevelsOf(engine)
    props.onSubmit({
      vendor: engine,
      ...(applicable.length > 0 ? { effort: seedEffort(engine, effort) } : {}),
      ...(engineAcceptsModel(engine) ? { model: model.value.trim() } : {}),
    })
    dialog.clear()
  }

  const rows = engines.map((engine, i) => ({
    key: `${i}:${engine}`,
    body: engineDisplayName(engine),
    accent: engine === props.current,
    dim: engine === props.current ? t("tasks.changeEngine.current") : undefined,
  }))

  useBindings(() => ({
    bindings: [
      { key: "up", cmd: () => (modelFocused ? model.moveCursor(-1) : move(-1)) },
      { key: "down", cmd: () => (modelFocused ? model.moveCursor(1) : move(1)) },
      ...(modelFocused
        ? []
        : [
            { key: "left", cmd: () => stepEffort(-1) },
            { key: "right", cmd: () => stepEffort(1) },
            { key: "h", cmd: () => stepEffort(-1) },
            { key: "l", cmd: () => stepEffort(1) },
            { key: "return", cmd: () => commit(engines[cursor] ?? props.current) },
          ]),
      ...(modelRow ? [{ key: "tab", cmd: () => setField((f) => (f === "engine" ? "model" : "engine")) }] : []),
    ],
  }))

  const footer = [
    t("tasks.changeEngine.footer.engine"),
    ...(modelRow ? [t("tasks.changeEngine.footer.model")] : []),
    ...(effortChoices.length > 0 ? [t("tasks.changeEngine.footer.effort")] : []),
    t("tasks.changeEngine.footer.set"),
    t("tasks.changeEngine.footer.cancel"),
  ].join(" · ")

  return (
    <box paddingLeft={padX} paddingRight={padX} gap={1}>
      <box flexDirection="row" justifyContent="space-between">
        <text attributes={TextAttributes.BOLD} fg={theme.text}>
          {t("tasks.changeEngine.title")}
        </text>
        <text fg={theme.textMuted} onMouseUp={() => props.onCancel()}>
          esc
        </text>
      </box>
      <PickerList
        window={window}
        cursor={cursor}
        rows={rows}
        onPick={(absoluteIndex) => commit(engines[absoluteIndex] ?? props.current)}
        paddingBottom={effortChoices.length > 0 || modelRow ? 0 : 1}
        focused={!modelFocused}
      />
      {modelRow ? (
        <ModelSection
          field={model}
          focused={modelFocused}
          hint="tab"
          onFocus={() => setField("model")}
          onSubmit={() => commit(cursorEngine)}
        />
      ) : null}
      {effortChoices.length > 0 ? (
        <DialogSection label={t("tasks.changeEngine.effortLabel")} focused={false} hint="←/→">
          <ChipRow
            choices={effortChoices}
            selected={effort}
            display={(choice) =>
              choice === NO_EFFORT ? t("tasks.changeEngine.noEffort") : effortLabel(levels, choice)
            }
            onPick={(choice) => setEffort(choice)}
          />
        </DialogSection>
      ) : null}
      <box paddingBottom={1}>
        <text fg={theme.textMuted}>{footer}</text>
      </box>
    </box>
  )
}

function show(
  dialog: DialogContext,
  opts: { engines: readonly VendorId[]; current: VendorId; currentEffort?: string; currentModel?: string },
): Promise<EnginePickResult | undefined> {
  return showDialog<EnginePickResult>(dialog, (resolve) => (
    <EnginePickerDialogView
      engines={opts.engines}
      current={opts.current}
      currentEffort={opts.currentEffort}
      currentModel={opts.currentModel}
      onSubmit={(v) => resolve(v)}
      onCancel={() => resolve(undefined)}
    />
  ))
}

export const EnginePickerDialog = {
  show,
}
