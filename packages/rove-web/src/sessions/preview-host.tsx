import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { useEffect } from "react"
import { ArtifactView } from "../artifacts/artifact-view.tsx"
import { artifactKind, isMedia } from "../artifacts/artifact.ts"
import { fileViewKey, leaveLine, showLine, showSource, sourceShown } from "../artifacts/file-view-state.ts"
import { useFileChanges } from "../artifacts/live-reload.ts"
import { jumpWaits } from "../browser/file-jump.ts"
import { savedFiles } from "../files/file-source.ts"
import { t, useLocale } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { relayed } from "../relay/relay-transport.ts"
import { useNarrow } from "../shell/layout.ts"
import { useStore } from "../store.ts"
import type { Preview } from "../ui.ts"
import { type ChangesBar, PreviewView } from "./preview-view.tsx"

export function PreviewHost(props: {
  model: AppModel
  view: Preview
  active: boolean
  restored: boolean
  reloadAt?: number | string
  onClose: () => void
  notesTo?: { readonly taskId: string; readonly path: string }
  bar?: ChangesBar
}) {
  useLocale()
  const { model, view } = props
  const kind = view.path === "." ? null : artifactKind(view.path)
  const key = fileViewKey(view.taskId, view.path)
  const media = isMedia(kind)
  const page = kind === "html" && view.file === true
  const source = useStore(sourceShown).has(key) && !media && !page
  const watching = props.active && (kind !== null || view.file === true) && !(media && relayed)
  const changes = useFileChanges(model, view.taskId, view.path, watching)
  const reloadAt = `${props.reloadAt ?? ""}|${useStore(savedFiles).get(key) ?? ""}|${changes}`
  const readable = !page && kind !== null && kind !== "image" && kind !== "pdf" && !media
  const { jump } = view
  const opened = view.file === true && !jump
  useEffect(() => {
    if (opened) leaveLine(key)
  }, [opened, key])
  useEffect(() => {
    if (readable && jumpWaits(jump)) showLine(key)
  }, [readable, jump, key])
  const tucked = useNarrow() && view.file === true
  const pill = (label: string, on: boolean, pick: () => void) => (
    <Button variant="pill" hit="tight" aria-current={on} onClick={pick}>
      {label}
    </Button>
  )
  const modes = !tucked && !media && !page && kind && (
    <>
      {pill(t("artifact.preview"), !source, () => showSource(key, false))}
      {pill(t("artifact.source"), source, () => showSource(key, true))}
    </>
  )
  if (!kind) return <PreviewView {...props} reloadAt={reloadAt} />
  return (
    <div data-file-view={key} className="flex min-h-0 min-w-0 flex-1 flex-col">
      {modes && <div className="flex gap-x-3 px-2 py-1">{modes}</div>}
      <div className={source ? "hidden" : "flex min-h-0 min-w-0 flex-1 flex-col"}>
        <ArtifactView
          model={model}
          taskId={view.taskId}
          path={view.path}
          kind={kind}
          reloadAt={reloadAt}
          notesTucked={tucked || page}
          notesTo={props.notesTo}
        />
      </div>
      {source && <PreviewView {...props} reloadAt={reloadAt} />}
    </div>
  )
}
