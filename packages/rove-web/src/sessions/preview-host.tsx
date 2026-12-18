import { useState } from "react"
import { ArtifactView } from "../artifacts/artifact-view.tsx"
import { artifactKind } from "../artifacts/artifact.ts"
import { t, useLocale } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import type { Preview } from "../ui.ts"
import { Button } from "../ui/button.tsx"
import { PreviewView } from "./preview-view.tsx"

export function PreviewHost(props: {
  model: AppModel
  view: Preview
  active: boolean
  restored: boolean
  reloadAt?: number | string
  onClose: () => void
}) {
  useLocale()
  const { model, view, reloadAt } = props
  const kind = view.path === "." ? null : artifactKind(view.path)
  const [sourceOf, setSourceOf] = useState<string | null>(null)
  if (!kind) return <PreviewView {...props} />
  const source = sourceOf === view.path
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex gap-x-3 px-2.5 py-1">
        <Button variant="pill" hit="tight" aria-current={!source} onClick={() => setSourceOf(null)}>
          {t("artifact.preview")}
        </Button>
        <Button variant="pill" hit="tight" aria-current={source} onClick={() => setSourceOf(view.path)}>
          {t("artifact.source")}
        </Button>
      </div>
      <div className={source ? "hidden" : "flex min-h-0 min-w-0 flex-1 flex-col"}>
        <ArtifactView model={model} taskId={view.taskId} path={view.path} kind={kind} reloadAt={reloadAt} />
      </div>
      {source && <PreviewView {...props} />}
    </div>
  )
}
