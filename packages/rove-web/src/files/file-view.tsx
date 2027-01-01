import { useEffect } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { ArtifactView } from "../artifacts/artifact-view.tsx"
import { artifactKind, isMedia } from "../artifacts/artifact.ts"
import {
  drawnShown,
  editorShown,
  fileViewKey,
  leaveLine,
  showDrawn,
  showEditor,
  showLine,
  showSource,
  sourceShown,
} from "../artifacts/file-view-state.ts"
import { useFileChanges } from "../artifacts/live-reload.ts"
import { type BrowserTab, browserUrl } from "../browser/browser-tabs.ts"
import { isWebPage } from "../browser/browser-url.ts"
import { useFileReader, useReloads } from "../browser/file-home.ts"
import { jumpWaits } from "../browser/file-jump.ts"
import { usePageMenu } from "../browser/phone-browser-more.tsx"
import { hasWorkingDiff } from "../diff/file-status.ts"
import { t, useLocale } from "../i18n/index.ts"
import { useRow } from "../lib/every-row.ts"
import { useRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { openDiff, openFile } from "../panels/panel-state.ts"
import { relayed } from "../relay/relay-transport.ts"
import { PreviewView } from "../sessions/preview-view.tsx"
import { useNarrow } from "../shell/layout.ts"
import { useStore } from "../store.ts"
import type { MenuItem, Preview } from "../ui.ts"
import { FileEditor } from "./file-editor.tsx"
import { FileBelow, FileHead, FilePaper } from "./file-head.tsx"
import { canEdit, savedFiles } from "./file-source.ts"

interface Shown {
  readonly model: AppModel
  readonly task: TaskRow
  readonly tab: BrowserTab
  readonly path: string
  readonly shown: boolean
  readonly restored: boolean
  readonly onClose: () => void
  readonly onStep: (at: number) => void
}

export function FileView(props: Shown) {
  useLocale()
  const { model, task, tab, path } = props
  const reader = useFileReader(model, task.id, path)
  const [reloads, readAgain] = useReloads(path)
  const narrow = useNarrow()
  if (!reader) return null
  const jump = tab.jump?.url === browserUrl(tab) ? tab.jump : undefined
  const view: Preview = {
    ...reader,
    scope: "working",
    file: true,
    ...(reader.taskId === task.id ? {} : { borrowed: true }),
    ...(jump ? { jump } : {}),
  }
  const reloadAt = `${reloads}:${tab.read ?? ""}`
  return (
    <div data-file-code={path} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <FileFace {...props} view={view} narrow={narrow} reloadAt={reloadAt} readAgain={readAgain} />
    </div>
  )
}

function FileFace(
  props: Shown & {
    readonly view: Preview
    readonly narrow: boolean
    readonly reloadAt: string
    readonly readAgain: () => void
  },
) {
  const { model, task, tab, path, view, shown, narrow } = props
  const { taskId, jump } = view
  const key = fileViewKey(taskId, view.path)
  const kind = artifactKind(path)
  const page = isWebPage(path)
  const media = isMedia(kind)
  const fixed = media || kind === "image" || kind === "pdf"
  const inSource = useStore(sourceShown).has(key)
  const inEditor = useStore(editorShown).has(key)
  const inTree = useStore(drawnShown).has(key)
  const tree = kind === "json" && !narrow
  const drawn = kind !== null && !page && (fixed || (tree ? inTree : !inSource && !inEditor))
  const writeKey = page ? `${key}\0code` : key
  const write = {
    on: useStore(editorShown).has(writeKey),
    set: (on: boolean) => (on ? showEditor(writeKey) : showSource(writeKey, kind !== null && !page)),
  }
  const editable = canEdit(view.path, useRow(model, taskId))
  const changes = useFileChanges(model, taskId, view.path, shown && (drawn || !editable) && !(media && relayed))
  const reloadAt = `${props.reloadAt}|${useStore(savedFiles).get(key) ?? ""}|${changes}`
  const diff = useRemembered<{ files: Parameters<typeof hasWorkingDiff>[0] }>(
    model,
    "diff.files",
    shown && !view.borrowed ? { taskId } : null,
  )
  useEffect(() => {
    if (!jump) leaveLine(key)
  }, [jump, key])
  const leftInCode = page && (inSource || inEditor)
  useEffect(() => {
    if (leftInCode) showSource(key, false)
  }, [leftInCode, key])
  useEffect(() => {
    if (!drawn || fixed || !jumpWaits(jump)) return
    if (tree) showDrawn(key, false)
    else showLine(key)
  }, [drawn, fixed, jump, key, tree])

  const flip = () => {
    if (page) openFile(task.id, path)
    else if (tree) showDrawn(key, !drawn)
    else showSource(key, drawn)
  }
  const diffItem: MenuItem[] = hasWorkingDiff(diff.value?.files ?? [], view.path)
    ? [
        {
          label: t("preview.modeDiff"),
          section: "go",
          run: () => openDiff({ taskId, path: view.path, scope: "working" }),
        },
      ]
    : []
  usePageMenu(narrow && shown, () => diffItem)
  const items: MenuItem[] = [
    { label: t("browser.reload"), section: "go", run: props.readAgain },
    ...(tab.at > 0 ? [{ label: t("browser.back"), section: "go", run: () => props.onStep(tab.at - 1) }] : []),
    ...(tab.at < tab.urls.length - 1
      ? [{ label: t("browser.forward"), section: "go", run: () => props.onStep(tab.at + 1) }]
      : []),
    ...diffItem,
  ]
  const head = {
    model,
    task,
    path,
    items,
    face: kind === null || fixed ? undefined : { drawn, page, flip },
  }
  const reading = (
    <PreviewView
      model={model}
      view={view}
      active={shown}
      reloadAt={reloadAt}
      restored={props.restored}
      onClose={props.onClose}
      notesTo={{ taskId: task.id }}
    />
  )
  const code = editable ? (
    <FileEditor
      model={model}
      taskId={taskId}
      path={view.path}
      shown={shown && !drawn}
      jump={jumpWaits(jump) ? jump : undefined}
      mark={jump}
      head={head}
      write={write}
      reading={reading}
    />
  ) : narrow ? (
    reading
  ) : (
    <FileBelow>
      <FileHead {...head} />
      {reading}
    </FileBelow>
  )
  if (narrow && drawn && kind)
    return (
      <ArtifactView
        model={model}
        taskId={taskId}
        path={view.path}
        kind={kind}
        reloadAt={reloadAt}
        notesTucked
        notesTo={{ taskId: task.id, path }}
      />
    )
  if (narrow && !editable) return code
  return (
    <FilePaper>
      {drawn && kind ? (
        <FileBelow>
          <FileHead {...head} />
          <ArtifactView
            model={model}
            taskId={taskId}
            path={view.path}
            kind={kind}
            reloadAt={reloadAt}
            notesTo={{ taskId: task.id, path }}
          />
        </FileBelow>
      ) : (
        code
      )}
    </FilePaper>
  )
}
