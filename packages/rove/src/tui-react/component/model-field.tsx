/** @jsxImportSource @opentui/react */

import { type EngineModel, engineEntry } from "@sma1lboy/rove-core/engine/core/registry.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { useEffect, useMemo, useRef, useState } from "react"
import { type PickerWindow, clampCursor, stripNewlines, windowAround } from "../../tui/component/new-task-dialog/state"
import { useTheme } from "../context/theme"
import { useT } from "../i18n"
import { DialogField, DialogSection } from "../ui/dialog-parts"
import { INPUT_SCROLL } from "../ui/input-scroll"
import { PickerList } from "./new-task-dialog/picker-list"

export function engineAcceptsModel(vendor: VendorId): boolean {
  return engineEntry(vendor).modelArgv !== undefined
}

const lists = new Map<VendorId, Promise<readonly EngineModel[]>>()

function modelsFor(vendor: VendorId): Promise<readonly EngineModel[]> | null {
  const list = engineEntry(vendor).listModels
  if (!list) return null
  let pending = lists.get(vendor)
  if (!pending) {
    pending = list("again").then(
      (models) => {
        if (models.length === 0) lists.delete(vendor)
        return models
      },
      (err) => {
        lists.delete(vendor)
        throw err
      },
    )
    lists.set(vendor, pending)
  }
  return pending
}

function filterModels(models: readonly EngineModel[], query: string): readonly EngineModel[] {
  const q = query.trim().toLowerCase()
  if (!q) return models
  return models.filter((m) => m.id.toLowerCase().includes(q) || m.label?.toLowerCase().includes(q))
}

export type ModelListStatus = "none" | "loading" | "loaded" | "failed"

export function useModelField(opts: {
  vendor: VendorId
  pickerRows: number
  initial?: string
  initialVendor?: VendorId
  seedKey?: number
}) {
  const [query, setQuery] = useState(() => (opts.vendor === opts.initialVendor ? (opts.initial ?? "") : ""))
  const [cursor, setCursor] = useState(-1)
  const [models, setModels] = useState<readonly EngineModel[]>([])
  const [status, setStatus] = useState<ModelListStatus>("none")

  // biome-ignore lint/correctness/useExhaustiveDependencies: the engine (and an explicit re-seed) are the invalidation keys — the list and the seed both follow them.
  useEffect(() => {
    setQuery(opts.vendor === opts.initialVendor ? (opts.initial ?? "") : "")
    setCursor(-1)
    const pending = modelsFor(opts.vendor)
    if (!pending) {
      setModels([])
      setStatus("none")
      return
    }
    let live = true
    setStatus("loading")
    pending.then(
      (list) => {
        if (!live) return
        setModels(list)
        setStatus("loaded")
      },
      () => {
        if (!live) return
        setModels([])
        setStatus("failed")
      },
    )
    return () => {
      live = false
    }
  }, [opts.vendor, opts.seedKey])

  const suggestions = useMemo(() => filterModels(models, query), [models, query])
  const value = cursor >= 0 ? (suggestions[cursor]?.id ?? query) : query
  const shown = useRef(value)
  shown.current = value
  const window: PickerWindow = windowAround(
    suggestions.map((m) => m.id),
    Math.max(0, cursor),
    opts.pickerRows,
  )

  function setText(v: string): void {
    if (v === shown.current) return
    setQuery(stripNewlines(v))
    setCursor(-1)
  }
  function moveCursor(delta: 1 | -1): void {
    if (suggestions.length === 0) return
    setCursor((c) => (c + delta < 0 ? -1 : clampCursor(c + delta, suggestions.length)))
  }
  function pickAt(absoluteIndex: number): void {
    if (suggestions[absoluteIndex]) setCursor(absoluteIndex)
  }

  return { value, query, cursor, suggestions, window, status, setText, moveCursor, pickAt }
}

export type ModelField = ReturnType<typeof useModelField>

export function ModelSection(props: {
  field: ModelField
  focused: boolean
  hint?: string
  onFocus: () => void
  onSubmit: () => void
}) {
  const { theme } = useTheme()
  const t = useT()
  const { field } = props
  const rows = field.suggestions
    .slice(field.window.start, field.window.start + field.window.items.length)
    .map((m, i) => ({
      key: `${field.window.start + i}:${m.id}`,
      body: m.id,
      accent: false,
      ...(m.label && m.label !== m.id ? { dim: m.label } : {}),
    }))
  return (
    <>
      <DialogSection
        label={t("tasks.engineModel.label")}
        focused={props.focused}
        hint={props.hint}
        onPress={props.onFocus}
      >
        <DialogField focused={props.focused}>
          <input
            {...INPUT_SCROLL}
            value={field.value}
            placeholder={t("tasks.engineModel.placeholder")}
            focused={props.focused}
            onMouseUp={props.onFocus}
            onInput={(v: string) => field.setText(v)}
            onSubmit={props.onSubmit}
          />
        </DialogField>
      </DialogSection>
      {props.focused && field.status === "loading" ? (
        <box paddingLeft={2} paddingBottom={1}>
          <text fg={theme.textMuted} wrapMode="none">
            {t("tasks.engineModel.loading")}
          </text>
        </box>
      ) : null}
      {props.focused && field.window.total > 0 ? (
        <PickerList window={field.window} cursor={field.cursor} rows={rows} onPick={field.pickAt} paddingBottom={1} />
      ) : null}
    </>
  )
}
