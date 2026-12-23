import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { useEffect } from "react"
import { ArtifactView } from "../artifacts/artifact-view.tsx"
import { artifactKind, isMedia } from "../artifacts/artifact.ts"
import { fileViewKey, showSource, sourceShown } from "../artifacts/file-view-state.ts"
import { jumpWaits } from "../browser/file-jump.ts"
import { t, useLocale } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { useNarrow } from "../shell/layout.ts"
import { useStore } from "../store.ts"
import type { Preview } from "../ui.ts"
import { PreviewView } from "./preview-view.tsx"

export function PreviewHost(props: {
  model: AppModel
  view: Preview
  active: boolean
  restored: boolean
  reloadAt?: number | string
  onClose: () => void
  notesTo?: { readonly taskId: string; readonly path: string }
}) {
  useLocale()
  const { model, view, reloadAt } = props
  const kind = view.path === "." ? null : artifactKind(view.path)
  const key = fileViewKey(view.taskId, view.path)
  const media = isMedia(kind)
  const source = useStore(sourceShown).has(key) && !media
  const readable = kind !== null && kind !== "image" && kind !== "pdf" && !media
  const { jump } = view
  useEffect(() => {
    if (readable && jumpWaits(jump)) showSource(key, true)
  }, [readable, jump, key])
  const tucked = useNarrow() && view.file === true
  if (!kind) return <PreviewView {...props} />
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {!tucked && !media && (
        <div className="flex gap-x-3 px-2.5 py-1">
          <Button variant="pill" hit="tight" aria-current={!source} onClick={() => showSource(key, false)}>
            {t("artifact.preview")}
          </Button>
          <Button variant="pill" hit="tight" aria-current={source} onClick={() => showSource(key, true)}>
            {t("artifact.source")}
          </Button>
        </div>
      )}
      <div className={source ? "hidden" : "flex min-h-0 min-w-0 flex-1 flex-col"}>
        <ArtifactView
          model={model}
          taskId={view.taskId}
          path={view.path}
          kind={kind}
          reloadAt={reloadAt}
          notesTucked={tucked}
          notesTo={props.notesTo}
        />
      </div>
      {source && <PreviewView {...props} />}
    </div>
  )
}
