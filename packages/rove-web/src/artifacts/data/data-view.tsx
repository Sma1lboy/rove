import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { type ReactNode, Suspense, lazy, useEffect } from "react"
import { t, useLocale } from "../../i18n/index.ts"
import { requireChunk } from "../../lib/chunk-load.ts"
import type { AppModel } from "../../model.ts"
import { Pending, SectionPending } from "../../ui/controls/stale.tsx"
import { ARTIFACT_NOTE } from "../../ui/shell/panel.ts"
import type { DataKind } from "../artifact.ts"
import { megabytes } from "../read-failure.ts"
import { JsonView } from "./json-view.tsx"
import { TableView } from "./table-view.tsx"
import { type DataFile, MOST_BYTES, useDataFile } from "./use-data-file.ts"

const loadNotebook = () => import("../notebook/notebook-view.tsx")
const NotebookView = lazy(() => requireChunk(loadNotebook()).then((m) => ({ default: m.NotebookView })))

export interface DataProps {
  readonly model: AppModel
  readonly taskId: string
  readonly file: DataFile
  readonly viewKey: string
  readonly path: string
  readonly notice: ReactNode
}

export function DataFileView(props: {
  model: AppModel
  taskId: string
  path: string
  kind: DataKind
  reloadAt: string
}) {
  useLocale()
  const { taskId, path } = props
  const file = useDataFile(props.model, taskId, path, props.reloadAt)
  const { parts, progress, error } = file
  useEffect(() => {
    if (props.kind === "notebook") loadNotebook().catch(() => {})
  }, [props.kind])
  if (!parts) {
    return (
      <div className="flex min-h-0 flex-1 flex-col px-3 py-2">
        {progress && progress.total > progress.read && (
          <p className="m-0 font-sans text-meta text-subtle-foreground" aria-live="polite">
            {t("dataView.reading", { read: megabytes(progress.read), total: megabytes(progress.total) })}
          </p>
        )}
        <SectionPending failed={error !== null} error={error ?? undefined} rows={8} onRetry={file.retry} />
      </div>
    )
  }
  const notice = (
    <>
      <ErrorLine className="px-3 py-1">{error}</ErrorLine>
      {!parts.whole && (
        <p className={ARTIFACT_NOTE}>
          {t(props.kind === "notebook" ? "notebook.partly" : "dataView.partly", {
            shown: megabytes(parts.bytes.length),
            size: megabytes(parts.size),
          })}{" "}
          {parts.bytes.length < MOST_BYTES && (
            <Button variant="link" disabled={progress !== null} onClick={file.readMore}>
              {progress
                ? t("dataView.reading", { read: megabytes(progress.read), total: megabytes(progress.total) })
                : t("dataView.readAll")}
            </Button>
          )}
        </p>
      )}
    </>
  )
  const View = props.kind === "table" ? TableView : props.kind === "json" ? JsonView : NotebookView
  return (
    <Suspense fallback={<Pending rows={8} className="px-3 py-2" />}>
      <View
        model={props.model}
        taskId={taskId}
        file={file}
        viewKey={`${taskId}\0${path}`}
        path={path}
        notice={notice}
      />
    </Suspense>
  )
}
