import { engineEntry } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { displayWidth } from "@sma1lboy/rove-core/lib/pure/display/display-width.ts"
import { SIDEBAR_ROWS_KEY, type SidebarRowStyle } from "@sma1lboy/rove-core/state/sidebar/sidebar-rows.ts"
import { BUILTIN_VENDORS } from "@sma1lboy/rove-core/types/vendor.ts"
import { useEffect, useRef } from "react"
import type { KVContext } from "../../context/kv"
import { t } from "../../i18n"
import type { DialogContext } from "../../ui/dialog"
import { DialogChoice } from "../../ui/dialog-choice"

const TITLE_CELLS = 24

function sampleRows(): readonly { title: string; glyph: string; caption: string }[] {
  const [first, second] = BUILTIN_VENDORS.map((vendor) => engineEntry(vendor).displayName)
  return [
    {
      title: t("tasks.rowsNotice.sampleA"),
      glyph: "⠿",
      caption: `${first} · ${t("tasks.look.working")} · 12s`,
    },
    {
      title: t("tasks.rowsNotice.sampleB"),
      glyph: "✓",
      caption: `${second} · ${t("tasks.look.done")} · 3m`,
    },
  ]
}

export function sidebarRowsPreview(style: SidebarRowStyle): string {
  return sampleRows()
    .map((row) => {
      const line = `  ● ${row.title}${" ".repeat(Math.max(1, TITLE_CELLS - displayWidth(row.title)))}${row.glyph}`
      return style === "single" ? line : `${line}\n    ${row.caption}`
    })
    .join(style === "single" ? "\n" : "\n\n")
}

export function useSidebarRowsNotice(deps: {
  dialog: DialogContext
  kv: KVContext
  freshInstall: boolean
  blocked: boolean
}): void {
  const asked = useRef(false)
  const fresh = useRef(deps.freshInstall)
  const depsRef = useRef(deps)
  depsRef.current = deps
  useEffect(() => {
    if (asked.current) return
    if (fresh.current) {
      asked.current = true
      if (deps.kv.get(SIDEBAR_ROWS_KEY, undefined) === undefined) deps.kv.set(SIDEBAR_ROWS_KEY, "twoLine")
      return
    }
    if (deps.blocked) return
    asked.current = true
    if (deps.kv.get(SIDEBAR_ROWS_KEY, undefined) !== undefined) return
    void DialogChoice.show<SidebarRowStyle>(deps.dialog, {
      title: t("tasks.rowsNotice.title"),
      message: t("tasks.rowsNotice.body", {
        before: sidebarRowsPreview("single"),
        after: sidebarRowsPreview("twoLine"),
      }),
      options: [
        { value: "twoLine", label: t("tasks.rowsNotice.keep") },
        { value: "single", label: t("tasks.rowsNotice.single") },
      ],
    }).then((pick) => depsRef.current.kv.set(SIDEBAR_ROWS_KEY, pick ?? "twoLine"))
  }, [deps.blocked, deps.kv, deps.dialog])
}
