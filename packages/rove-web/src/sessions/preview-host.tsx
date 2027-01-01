import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { useEffect } from "react"
import { ArtifactView } from "../artifacts/artifact-view.tsx"
import { artifactKind, isMedia } from "../artifacts/artifact.ts"
import { editorShown, fileViewKey, leaveLine, showLine, showSource, sourceShown } from "../artifacts/file-view-state.ts"
import { useFileChanges } from "../artifacts/live-reload.ts"
import { jumpWaits } from "../browser/file-jump.ts"
import { FileEditor } from "../files/file-editor.tsx"
import { canEdit, savedFiles } from "../files/file-source.ts"
import { editPlace, startEditing } from "../files/start-editing.ts"
import { t, useLocale } from "../i18n/index.ts"
import { useRow } from "../lib/every-row.ts"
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
  const task = useRow(model, view.taskId)
  const editable = view.file === true && canEdit(view.path, task)
  const editing = useStore(editorShown).has(key) && editable && !page
  const place = useStore(editPlace)
  const watching = props.active && !editing && (kind !== null || view.file === true) && !(media && relayed)
  const changes = useFileChanges(model, view.taskId, view.path, watching)
  const reloadAt = `${props.reloadAt ?? ""}|${useStore(savedFiles).get(key) ?? ""}|${changes}`
  const readable = !page && kind !== null && kind !== "image" && kind !== "pdf" && !media
  const { jump } = view
  const left = place?.key === key ? place.jump : undefined
  const resumed = left && (left.line === jump?.line ? { ...left, ...jump, at: left.at } : left)
  const opened = view.file === true && !jump
  useEffect(() => {
    if (opened) leaveLine(key)
  }, [opened, key])
  useEffect(() => {
    if (readable && !editing && jumpWaits(jump)) showLine(key)
  }, [readable, editing, jump, key])
  const tucked = useNarrow() && view.file === true
  const pill = (label: string, on: boolean, pick: () => void) => (
    <Button variant="pill" hit="tight" aria-current={on} onClick={pick}>
      {label}
    </Button>
  )
  const modes = !tucked && !media && !page && (kind || editable) && (
    <>
      {kind && pill(t("artifact.preview"), !source && !editing, () => showSource(key, false))}
      {pill(t(kind ? "artifact.source" : "docs.read"), !editing && (source || !kind), () =>
        showSource(key, kind !== null),
      )}
      {editable && pill(t("docs.edit"), editing, () => startEditing(key))}
    </>
  )
  if (!kind && !editable) return <PreviewView {...props} reloadAt={reloadAt} />
  return (
    <div data-file-view={key} className="flex min-h-0 min-w-0 flex-1 flex-col">
      {modes && kind && !editing && <div className="flex gap-x-3 px-2 py-1">{modes}</div>}
      {kind && (
        <div className={source || editing ? "hidden" : "flex min-h-0 min-w-0 flex-1 flex-col"}>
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
      )}
      {editing ? (
        <FileEditor
          model={model}
          taskId={view.taskId}
          path={view.path}
          shown={props.active}
          quoteTo={props.notesTo?.taskId ?? view.taskId}
          jump={jumpWaits(jump) ? jump : resumed}
          mark={jump}
          modes={modes}
        />
      ) : (
        (source || !kind) && <PreviewView {...props} reloadAt={reloadAt} modes={kind ? undefined : modes} />
      )}
    </div>
  )
}
