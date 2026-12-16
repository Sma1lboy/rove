import {
  type NavLevel,
  SECTIONS,
  type SectionId,
  type SettingsRowsInput,
  rowIndex,
  sectionRows,
} from "@sma1lboy/rove-client/settings/model.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { useEffect, useMemo, useState } from "react"
import { stripNewlines } from "../../../tui/component/new-task-dialog/state"
import { tKeys, useT } from "../../i18n"
import { useBindings } from "../../lib/keymap"
import { type TuiSettingHit, searchTuiSettings } from "./search-catalog"

type SettingsSearchOpts = {
  enabled: boolean
  rowsInput: SettingsRowsInput
  engineName: (vendor: VendorId) => string
  section: SectionId
  setSection: (id: SectionId) => void
  setCursor: (index: number) => void
  setLevel: (level: NavLevel) => void
  setBodyRow: (row: number) => void
  onClosePage: () => void
}

function jumpToSettingsHit(
  opts: SettingsSearchOpts,
  hit: TuiSettingHit,
  close: () => void,
  setPendingJump: (next: { section: SectionId; rowId: string } | null) => void,
): void {
  close()
  const sectionIdx = SECTIONS.findIndex((s) => s.id === hit.section)
  opts.setSection(hit.section)
  if (sectionIdx >= 0) opts.setCursor(sectionIdx)

  const targetRows = sectionRows(hit.section, opts.rowsInput)
  const idx = hit.id ? rowIndex(targetRows, hit.id) : -1
  if (idx >= 0) {
    opts.setLevel("body")
    opts.setBodyRow(idx)
    setPendingJump(null)
  } else if (hit.id) {
    opts.setLevel(targetRows.length > 0 ? "body" : "sidebar")
    opts.setBodyRow(0)
    setPendingJump({ section: hit.section, rowId: hit.id })
  } else {
    opts.setLevel(targetRows.length > 0 ? "body" : "sidebar")
    opts.setBodyRow(0)
    setPendingJump(null)
  }
}

export function useSettingsSearch(opts: SettingsSearchOpts) {
  const t = useT()
  const [active, setActive] = useState(false)
  const [query, setQuery] = useState("")
  const [cursor, setSearchCursor] = useState(0)
  const [pendingJump, setPendingJump] = useState<{ section: SectionId; rowId: string } | null>(null)

  const showingResults = active && query.trim() !== ""
  const results = useMemo(
    () =>
      showingResults ? searchTuiSettings(query, { ...opts.rowsInput, engineName: opts.engineName }, t, tKeys) : [],
    [showingResults, query, opts.rowsInput, opts.engineName, t],
  )
  const clampedCursor = Math.min(cursor, Math.max(0, results.length - 1))

  const close = () => {
    setActive(false)
    setQuery("")
    setSearchCursor(0)
  }

  const jumpTo = (hit: TuiSettingHit) => jumpToSettingsHit(opts, hit, close, setPendingJump)

  useEffect(() => {
    if (!pendingJump || pendingJump.section !== opts.section) return
    const targetRows = sectionRows(opts.section, opts.rowsInput)
    const idx = rowIndex(targetRows, pendingJump.rowId)
    if (idx >= 0) {
      opts.setLevel("body")
      opts.setBodyRow(idx)
      setPendingJump(null)
    }
  }, [pendingJump, opts.section, opts.rowsInput, opts.setLevel, opts.setBodyRow])

  const step = (delta: 1 | -1) => {
    if (results.length > 0) setSearchCursor((clampedCursor + delta + results.length) % results.length)
  }

  useBindings(() => ({
    enabled: opts.enabled && active,
    bindings: [
      { key: "escape", cmd: close },
      { key: "ctrl+c", cmd: opts.onClosePage },
      { key: "down", cmd: () => step(1) },
      { key: "up", cmd: () => step(-1) },
      { key: "tab", cmd: () => step(1) },
      { key: "shift+tab", cmd: () => step(-1) },
      {
        key: "return",
        cmd: () => {
          const hit = results[clampedCursor]
          if (hit) jumpTo(hit)
          else if (query.trim() === "") close()
        },
      },
    ],
  }))

  return {
    active,
    showingResults,
    query,
    results,
    cursor: clampedCursor,
    open: () => {
      setActive(true)
      setSearchCursor(0)
    },
    close,
    onInput: (value: string) => {
      setQuery(stripNewlines(value))
      setSearchCursor(0)
    },
    jumpTo,
  }
}
