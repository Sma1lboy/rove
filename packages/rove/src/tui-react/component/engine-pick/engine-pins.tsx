/** @jsxImportSource @opentui/react */

import { engineEntry } from "@sma1lboy/rove-core/engine/core/registry.ts"
import type { EnginePick } from "@sma1lboy/rove-core/state/prefs/vendor-prefs.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { useState } from "react"
import { pickerVisibleRows } from "../../../tui/component/new-task-dialog/state"
import { effortLabel } from "../../../tui/lib/effort-glyph"
import { useTheme } from "../../context/theme"
import { useT } from "../../i18n"
import { useTerminalSize } from "../../lib/use-terminal-size"
import { ChipButton, ChipRow, DialogSection } from "../../ui/dialog-parts"
import { ModelSection, engineAcceptsModel, useModelField } from "../model-field"

export type PinField = "model" | "effort"

const MODEL_ROWS = 5

export function useEnginePins(vendor: VendorId, startOf: (vendor: VendorId) => EnginePick) {
  const seed = (of: VendorId) => ({ of, model: "", modelEffort: "", ...startOf(of) })
  const [held, setHeld] = useState(() => seed(vendor))
  const pick = held.of === vendor ? held : seed(vendor)
  if (pick !== held) setHeld(pick)

  const levels = engineEntry(vendor).effortLevels ?? []
  const choices = levels.length > 0 ? ["", ...levels] : []
  const effort = levels.includes(pick.modelEffort) ? pick.modelEffort : ""
  const acceptsModel = engineAcceptsModel(vendor)
  const model = useModelField({
    vendor,
    pickerRows: pickerVisibleRows(useTerminalSize().height, MODEL_ROWS),
    initial: pick.model,
    initialVendor: vendor,
  })
  const setEffort = (modelEffort: string) => setHeld((now) => ({ ...now, modelEffort }))
  const fields: readonly PinField[] = [
    ...(acceptsModel ? (["model"] as const) : []),
    ...(choices.length > 0 ? (["effort"] as const) : []),
  ]
  return {
    fields,
    model,
    choices,
    effort,
    setEffort,
    stepEffort(dir: 1 | -1): void {
      const at = Math.max(0, Math.min(choices.length - 1, choices.indexOf(effort) + dir))
      setEffort(choices[at] ?? "")
    },
    picked(): EnginePick {
      const typed = acceptsModel ? model.value.trim() : ""
      return { ...(typed ? { model: typed } : {}), ...(effort ? { modelEffort: effort } : {}) }
    },
  }
}

export type EnginePinsField = ReturnType<typeof useEnginePins>

export function useEffortText(choices: readonly string[]): (choice: string) => string {
  const t = useT()
  return (choice) => (choice === "" ? t("tasks.changeEngine.noEffort") : effortLabel(choices.slice(1), choice))
}

export function EffortSection(props: {
  choices: readonly string[]
  effort: string
  focused: boolean
  onPick: (effort: string) => void
  onFocus?: () => void
}) {
  const { theme } = useTheme()
  const t = useT()
  const text = useEffortText(props.choices)
  if (props.choices.length === 0)
    return (
      <DialogSection label={t("tasks.changeEngine.effortLabel")} focused={false}>
        <text fg={theme.textMuted}>{t("tasks.changeEngine.effortNone")}</text>
      </DialogSection>
    )
  return (
    <DialogSection
      label={t("tasks.changeEngine.effortLabel")}
      focused={props.focused}
      hint="←/→"
      onPress={props.onFocus}
    >
      <ChipRow
        choices={props.choices}
        selected={props.effort}
        display={text}
        onPick={(choice) => {
          props.onFocus?.()
          props.onPick(choice)
        }}
      />
    </DialogSection>
  )
}

export function PinSections(props: {
  pins: EnginePinsField
  field: string
  onField: (field: PinField) => void
  onSubmit: () => void
}) {
  const { pins, field } = props
  return (
    <>
      {field === "model" ? (
        <ModelSection
          field={pins.model}
          focused={true}
          hint="↑/↓"
          onFocus={() => props.onField("model")}
          onSubmit={props.onSubmit}
        />
      ) : null}
      {field === (pins.choices.length > 0 ? "effort" : "engine") ? (
        <EffortSection
          choices={pins.choices}
          effort={pins.effort}
          focused={true}
          onPick={pins.setEffort}
          onFocus={() => props.onField("effort")}
        />
      ) : null}
    </>
  )
}

export function PinChips(props: { pins: EnginePinsField; field: string; onField: (field: PinField) => void }) {
  const { pins } = props
  const t = useT()
  const effortText = useEffortText(pins.choices)
  const labels: Record<PinField, string> = {
    model: pins.model.value.trim() || t("tasks.engineModel.label").toLowerCase(),
    effort: pins.effort ? effortText(pins.effort) : t("tasks.changeEngine.effortLabel").toLowerCase(),
  }
  return (
    <>
      {pins.fields.map((name) => (
        <ChipButton
          key={name}
          label={labels[name]}
          selected={props.field === name}
          tone="text"
          onPress={() => props.onField(name)}
        />
      ))}
    </>
  )
}
