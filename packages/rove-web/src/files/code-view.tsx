import { Button } from "@sma1lboy/rove-ui/button.tsx"
import type { TaskRow } from "rove-bridge/protocol"
import type { BrowserTab } from "../browser/browser-tabs.ts"
import { useFileReader } from "../browser/file-home.ts"
import { jumpWaits } from "../browser/file-jump.ts"
import { t, useLocale } from "../i18n/index.ts"
import { useRow } from "../lib/every-row.ts"
import type { AppModel } from "../model.ts"
import { openFile } from "../panels/panel-state.ts"
import { PreviewView } from "../sessions/preview-view.tsx"
import { useNarrow } from "../shell/layout.ts"
import { ROW_TITLE } from "../ui/rail/row.ts"
import { FileEditor } from "./file-editor.tsx"
import { canEdit } from "./file-source.ts"

export function CodeView(props: {
  model: AppModel
  task: TaskRow
  path: string
  shown: boolean
  restored: boolean
  jump?: BrowserTab["jump"] | undefined
  onClose: () => void
}) {
  useLocale()
  const { model, task, path, shown, jump } = props
  const reader = useFileReader(model, task.id, path)
  const home = useRow(model, reader?.taskId ?? task.id)
  const narrow = useNarrow()
  if (!reader) return null
  const name = narrow ? null : (
    <span className={`${ROW_TITLE} font-sans text-meta`} title={path}>
      {path.slice(path.lastIndexOf("/") + 1)}
    </span>
  )
  const toPage = narrow ? null : (
    <Button variant="pill" hit="tight" className="ml-auto" onClick={() => openFile(task.id, path)}>
      {t("artifact.preview")}
    </Button>
  )
  return (
    <div data-file-code={path} className="flex min-h-0 min-w-0 flex-1 flex-col">
      {canEdit(reader.path, home) ? (
        <FileEditor
          model={model}
          {...reader}
          shown={shown}
          quoteTo={task.id}
          jump={jumpWaits(jump) ? jump : undefined}
          mark={jump}
          modes={name}
          end={toPage}
        />
      ) : (
        <PreviewView
          model={model}
          view={{
            ...reader,
            scope: "working",
            file: true,
            ...(reader.taskId === task.id ? {} : { borrowed: true }),
            ...(jump ? { jump } : {}),
          }}
          active={shown}
          restored={props.restored}
          notesTo={{ taskId: task.id }}
          onClose={props.onClose}
          modes={
            narrow ? undefined : (
              <>
                {name}
                {toPage}
              </>
            )
          }
        />
      )}
    </div>
  )
}
