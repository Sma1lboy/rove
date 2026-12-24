import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { Fold } from "@sma1lboy/rove-ui/motion.tsx"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { t, useLocale } from "../i18n/index.ts"
import { compactAge } from "../inbox/inbox.ts"
import { UNKNOWN_OP, useRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { openMenu } from "../ui.ts"
import { DOC_LIST } from "../ui/controls/editor.ts"
import { HINT } from "../ui/controls/text.ts"
import { ROW_TITLE, rowClass } from "../ui/rail/row.ts"
import { CK_AGE } from "../ui/review/checks.ts"
import { docMenu, newDoc } from "./doc-actions.tsx"
import { DeletedDocs } from "./doc-history.tsx"
import { openDoc } from "./doc-links.tsx"
import type { DocList } from "./doc-source.ts"
import { importDoc } from "./doc-transfer.tsx"

const LIST_MS = 5000
const NOT_HERE: ReadonlySet<string | undefined> = new Set(["DOC_NO_PROJECT", "DOC_UNSUPPORTED", UNKNOWN_OP])

export function DocsSection({ model, task, narrow }: { model: AppModel; task: TaskRow; narrow: boolean }) {
  useLocale()
  const params = task.noProject ? null : { taskId: task.id }
  const list = useRemembered<DocList>(model, "doc.list", params, { poll: LIST_MS })
  const [open, setOpen] = useState(true)
  if (params === null || NOT_HERE.has(list.code) || (!list.value && !list.failed)) return null
  const docs = list.value?.docs ?? []
  const now = Date.now()
  const title = task.machine ? t("docs.titleOn", { machine: task.machine.label }) : t("docs.title")
  return (
    <section
      className="flex flex-none flex-col gap-0.5 pb-2"
      aria-label={title}
      data-docs=""
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="flex items-center gap-1 px-2 font-sans">
        <Button
          variant="row"
          className="flex min-w-0 flex-1 items-center gap-2 text-left text-foreground"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <Chevron right={!open} />
          <span className="truncate text-muted-foreground" title={title}>
            {title}
          </span>
        </Button>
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
      </div>
      <Fold open={open}>
        <ErrorLine className="px-2">{list.failed && !list.value ? list.error : null}</ErrorLine>
        {list.value && docs.length === 0 && <p className={`${HINT} m-0 px-2`}>{t("docs.empty")}</p>}
        <div className={`${DOC_LIST} ${staleClass(list.stale)}`} aria-busy={list.stale || undefined}>
          {docs.map((doc) => (
            <Button
              key={doc.name}
              variant="row"
              title={doc.path}
              className={rowClass({ size: narrow ? "file-narrow" : "file" })}
              onClick={() => openDoc(task.id, doc.name)}
              onContextMenu={(e) => openMenu(e, docMenu(model, task, doc, list.reload))}
            >
              <span className={ROW_TITLE}>{doc.name}</span>
              <span className={CK_AGE}>{compactAge(now - Date.parse(doc.modifiedAt))}</span>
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
      </Fold>
    </section>
  )
}
