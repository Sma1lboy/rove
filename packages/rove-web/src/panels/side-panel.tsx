import { useEffect, useRef } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { useLocale } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { useStore } from "../store.ts"
import { SIDE_BODY, SIDE_COLUMN, SIDE_PANEL } from "../ui/shell/panel.ts"
import { PanelColumn, useSettledDiff, viewKey } from "./panel-column.tsx"
import { narrowView } from "./panel-layout.ts"
import { type Column, type PanelKind, columnOf, showKind } from "./panel-model.ts"
import { editPanel, useParkedBrowser, useTaskPanel } from "./panel-state.ts"

export function PhonePanel({ model, task }: { model: AppModel; task: TaskRow }) {
  useLocale()
  const panel = useTaskPanel(task.id)
  const parked = useParkedBrowser(task.id)
  const view = useStore(narrowView)
  const kind: PanelKind = view === "terminal" ? "files" : view
  const chosen = columnOf(panel, kind)
  useEffect(() => {
    if (!chosen) editPanel(task.id, (p) => showKind(p, kind))
  }, [chosen, kind, task.id])
  const visible = useSettledDiff(task, chosen ? [chosen] : [])
  const kept = columnOf(panel, "browser") ?? parked
  const rendered: readonly { readonly col: Column; readonly hidden: boolean }[] = [
    ...visible.map((col) => ({ col, hidden: false })),
    ...(kept && !visible.some((col) => col.kind === "browser") ? [{ col: kept, hidden: true }] : []),
  ]
  const restored = useRef(visible.map(viewKey))
  return (
    <aside data-tp-region="panel" className={SIDE_PANEL}>
      <div className={SIDE_BODY}>
        {rendered.map(({ col, hidden }, index) => (
          <section
            key={col.kind}
            className={hidden ? "hidden" : SIDE_COLUMN}
            data-kind={col.kind}
            data-align-scope=""
            aria-hidden={hidden || undefined}
            style={hidden ? undefined : { gridColumn: 1 }}
          >
            <PanelColumn
              model={model}
              task={task}
              column={col}
              narrow
              restored={restored.current.includes(viewKey(col))}
              index={index}
              hidden={hidden}
              filesOpen={kind === "files"}
            />
          </section>
        ))}
      </div>
    </aside>
  )
}
