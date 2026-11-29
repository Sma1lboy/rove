/**
 * State and keybindings for TUI Settings search (`/` to enter, ↑/↓ to select, Enter to jump, Esc to cancel).
 */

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

export function useSettingsSearch(opts: {
  enabled: boolean
  rowsInput: SettingsRowsInput
  engineName: (vendor: VendorId) => string
  section: SectionId
  setSection: (id: SectionId) => void
  setCursor: (index: number) => void
  setLevel: (level: NavLevel) => void
  setBodyRow: (row: number) => void
  onClosePage: () => void
}) {
  const t = useT()
  const [active, setActive] = useState(false)
  const [query, setQuery] = useState("")
  const [cursor, setSearchCursor] = useState(0)
  // Lazily-loaded sections (plugins, marketplace) may receive their rows after jumping.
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

  const open = () => {
    setActive(true)
    setSearchCursor(0)
  }

  const jumpTo = (hit: TuiSettingHit) => {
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

  useBindings(() => ({
    enabled: opts.enabled && active,
    bindings: [
      { key: "escape", cmd: close },
      { key: "ctrl+c", cmd: opts.onClosePage },
      {
        key: "down",
        cmd: () => {
          if (results.length > 0) setSearchCursor((clampedCursor + 1) % results.length)
        },
      },
      {
        key: "up",
        cmd: () => {
          if (results.length > 0) setSearchCursor((clampedCursor - 1 + results.length) % results.length)
        },
      },
      {
        key: "tab",
        cmd: () => {
          if (results.length > 0) setSearchCursor((clampedCursor + 1) % results.length)
        },
      },
      {
        key: "shift+tab",
        cmd: () => {
          if (results.length > 0) setSearchCursor((clampedCursor - 1 + results.length) % results.length)
        },
      },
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
    open,
    close,
    onInput: (value: string) => {
      setQuery(stripNewlines(value))
      setSearchCursor(0)
    },
    jumpTo,
  }
}
