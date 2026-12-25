import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { useShownFile } from "../files/shown-file.ts"
import { t, useLocale } from "../i18n/index.ts"
import { compactAge } from "../inbox/inbox.ts"
import { UNKNOWN_OP, useRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { openMenu } from "../ui.ts"
import { DOC_LIST } from "../ui/controls/editor.ts"
import { ROW_TITLE, rowClass } from "../ui/rail/row.ts"
import { PANE_HINT, PANE_INSET, PANE_LEAD, PANE_NOTE, PaneSection } from "../ui/shell/pane.tsx"
import { docMenu, newDoc } from "./doc-actions.tsx"
import { DeletedDocs } from "./doc-history.tsx"
import { openDoc } from "./doc-links.tsx"
import type { DocList } from "./doc-source.ts"
import { importDoc } from "./doc-transfer.tsx"

const LIST_MS = 5000
const NOT_HERE: ReadonlySet<string | undefined> = new Set(["DOC_NO_PROJECT", "DOC_UNSUPPORTED", UNKNOWN_OP])

export function DocsSection({
  model,
  task,
  narrow,
  marked,
}: { model: AppModel; task: TaskRow; narrow: boolean; marked: boolean }) {
  useLocale()
  const params = task.noProject ? null : { taskId: task.id }
  const list = useRemembered<DocList>(model, "doc.list", params, { poll: LIST_MS })
  const [open, setOpen] = useState(true)
  const shown = useShownFile(task.id).doc
  if (params === null || NOT_HERE.has(list.code) || (!list.value && !list.failed)) return null
  const docs = list.value?.docs ?? []
  const now = Date.now()
  const title = task.machine ? t("docs.titleOn", { machine: task.machine.label }) : t("docs.title")
  return (
    <section className="flex-none" aria-label={title} data-docs="" onKeyDown={(e) => e.stopPropagation()}>
      <PaneSection
        title={<span className="min-w-0 truncate">{title}</span>}
        hint={title}
        open={open}
        onToggle={() => setOpen(!open)}
        tools={
          <>
            <Button
              variant="icon"
              aria-label={t("docs.importTitle")}
              title={t("docs.importTitle")}
              onClick={() =>
                importDoc(model, task, (name) => {
                  list.reload()
                  openDoc(task.id, name)
                })
              }
            >
              <Icon name="file-upload" />
            </Button>
            <Button
              variant="icon"
              aria-label={t("docs.new")}
              title={t("docs.new")}
              onClick={() => newDoc(model, task, list.reload)}
            >
              <Icon name="add" />
            </Button>
          </>
        }
      >
        <ErrorLine className={PANE_INSET}>{list.failed && !list.value ? list.error : null}</ErrorLine>
        {list.value && docs.length === 0 && <p className={PANE_HINT}>{t("docs.empty")}</p>}
        <div className={`${DOC_LIST} ${staleClass(list.stale)}`} aria-busy={list.stale || undefined}>
          {docs.map((doc) => (
            <Button
              key={doc.name}
              variant="row"
              title={doc.path}
              aria-current={doc.name === shown || undefined}
              className={rowClass({
                selected: marked && doc.name === shown,
                size: narrow ? "file-narrow" : "file",
                pane: true,
              })}
              onClick={() => openDoc(task.id, doc.name)}
              onContextMenu={(e) => openMenu(e, docMenu(model, task, doc, list.reload))}
            >
              <span className={PANE_LEAD} data-align-left="panel" />
              <span className={ROW_TITLE} data-align-left="pane-text">
                {doc.name}
              </span>
              <span className={PANE_NOTE} data-align-right="pane-end">
                {compactAge(now - Date.parse(doc.modifiedAt))}
              </span>
            </Button>
          ))}
        </div>
        {open && (
          <DeletedDocs
            model={model}
            task={task}
            onRestored={(name) => {
              list.reload()
              openDoc(task.id, name)
            }}
          />
        )}
      </PaneSection>
    </section>
  )
}
