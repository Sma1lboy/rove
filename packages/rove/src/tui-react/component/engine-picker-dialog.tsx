/** @jsxImportSource @opentui/react */

import { TextAttributes } from "@opentui/core"
import { engineDisplayName } from "@sma1lboy/rove-core/engine/session/interactive-command.ts"
import { getLastEnginePick, setLastEnginePick } from "@sma1lboy/rove-core/state/prefs/vendor-prefs.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { useState } from "react"
import type { PickerWindow } from "../../tui/component/new-task-dialog/state"
import { clampCursor } from "../../tui/component/new-task-dialog/state"
import { useTheme } from "../context/theme"
import { useT } from "../i18n"
import { useBindings } from "../lib/keymap"
import { type DialogContext, showDialog, useDialog, useDialogPaddingX } from "../ui/dialog"
import { EffortSection, useEnginePins } from "./engine-pick/engine-pins"
import { ModelSection } from "./model-field"
import { PickerList } from "./new-task-dialog/picker-list"

export type EnginePickResult = {
  readonly vendor: VendorId
  readonly effort?: string
  readonly model?: string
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
  const [field, setField] = useState<"engine" | "model">("engine")

  const window: PickerWindow = { items: [...engines], start: 0, total: engines.length }

  const cursorEngine = engines[cursor] ?? props.current
  const pins = useEnginePins(cursorEngine, (of) =>
    of === props.current ? { model: props.currentModel, modelEffort: props.currentEffort } : getLastEnginePick(of),
  )
  const { model } = pins
  const modelRow = pins.fields.includes("model")
  const effortRow = pins.fields.includes("effort")
  const modelFocused = modelRow && field === "model"

  function move(delta: 1 | -1): void {
    setCursor((c) => clampCursor(c + delta, engines.length))
  }

  function commit(): void {
    props.onSubmit({
      vendor: cursorEngine,
      ...(effortRow ? { effort: pins.effort } : {}),
      ...(modelRow ? { model: model.value.trim() } : {}),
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
            { key: "left", cmd: () => pins.stepEffort(-1) },
            { key: "right", cmd: () => pins.stepEffort(1) },
            { key: "h", cmd: () => pins.stepEffort(-1) },
            { key: "l", cmd: () => pins.stepEffort(1) },
            { key: "return", cmd: commit },
          ]),
      ...(modelRow ? [{ key: "tab", cmd: () => setField((f) => (f === "engine" ? "model" : "engine")) }] : []),
    ],
  }))

  const footer = [
    t("tasks.changeEngine.footer.engine"),
    ...(modelRow ? [t("tasks.changeEngine.footer.model")] : []),
    ...(effortRow ? [t("tasks.changeEngine.footer.effort")] : []),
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
        onPick={(at) => (at === cursor ? commit() : setCursor(at))}
        paddingBottom={0}
        focused={!modelFocused}
      />
      {modelRow ? (
        <ModelSection
          field={model}
          focused={modelFocused}
          hint="tab"
          onFocus={() => setField("model")}
          onSubmit={commit}
        />
      ) : null}
      <EffortSection choices={pins.choices} effort={pins.effort} focused={false} onPick={pins.setEffort} />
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
      onSubmit={(v) => {
        setLastEnginePick(v.vendor, { model: v.model, modelEffort: v.effort })
        resolve(v)
      }}
      onCancel={() => resolve(undefined)}
    />
  ))
}

export const EnginePickerDialog = {
  show,
}
