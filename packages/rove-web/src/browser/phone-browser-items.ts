import type { TaskRow } from "rove-bridge/protocol"
import { artifactKind, isMedia } from "../artifacts/artifact.ts"
import { editorShown, fileViewKey, notesAsked, showSource, sourceShown } from "../artifacts/file-view-state.ts"
import { fileByHand } from "../files/cut-short.ts"
import { canEdit } from "../files/file-source.ts"
import { startEditing } from "../files/start-editing.ts"
import { t } from "../i18n/index.ts"
import { type NarrowView, narrowView } from "../panels/panel-layout.ts"
import { closeBrowserTab, editBrowserColumn, openFile } from "../panels/panel-state.ts"
import { narrowViewsFor, showNarrowView, viewName } from "../rail/rail-chrome.tsx"
import { hasNoRepo } from "../review/code-home.ts"
import type { MenuItem } from "../ui.ts"
import {
  type BrowserColumn,
  type BrowserTab,
  activateTab,
  browserUrl,
  newTab,
  rereadFileTab,
  stepTab,
} from "./browser-tabs.ts"
import { filePath, isWebPage, sourceOf } from "./browser-url.ts"
import { fileReader } from "./file-home.ts"
import { tabName } from "./phone-browser-more.tsx"

export function phoneBrowserItems(
  taskId: string,
  tabId: string | null,
  bot: boolean,
  { column, tab }: { column: BrowserColumn; tab: BrowserTab },
  tasks: readonly TaskRow[] = [],
): MenuItem[] {
  const url = browserUrl(tab)
  const path = filePath(url)
  const edit = (change: (col: BrowserColumn) => BrowserColumn) => editBrowserColumn(taskId, change)
  const items: MenuItem[] = []
  const code = sourceOf(url)
  if (code !== null) items.push({ label: t("artifact.preview"), section: "look", run: () => openFile(taskId, code) })
  if (path !== null) {
    const reload = () => {
      fileByHand(path)
      edit((col) => rereadFileTab(col, url, Date.now()))
    }
    items.push({ label: t("browser.reload"), run: reload })
    if (tab.at > 0) items.push({ label: t("browser.back"), run: () => edit((col) => stepTab(col, tab.id, tab.at - 1)) })
    const reader = fileReader(taskId, path, tasks)
    const key = fileViewKey(reader.taskId, reader.path)
    const editable = canEdit(
      reader.path,
      tasks.find((task) => task.id === reader.taskId),
    )
    const editing = editable && editorShown.get().has(key)
    const editItem: MenuItem[] = editable
      ? [{ label: t("docs.edit"), section: "look", checked: editing, run: () => startEditing(key) }]
      : []
    if (isWebPage(path))
      items.push({
        label: t("artifact.source"),
        section: "look",
        run: () => openFile(taskId, path, undefined, "code"),
      })
    else if (artifactKind(path) && !isMedia(artifactKind(path))) {
      const source = sourceShown.get().has(key)
      items.push(
        {
          label: t("artifact.preview"),
          section: "look",
          checked: !source && !editing,
          run: () => showSource(key, false),
        },
        { label: t("artifact.source"), section: "look", checked: source && !editing, run: () => showSource(key, true) },
        ...editItem,
        {
          label: t("artifactNotes.title"),
          section: "look",
          run: () => {
            showSource(key, false)
            notesAsked.set(key)
          },
        },
      )
    } else if (editable) {
      items.push(
        { label: t("docs.read"), section: "look", checked: !editing, run: () => showSource(key, false) },
        ...editItem,
      )
    }
  }
  const tabs: MenuItem[] = column.tabs.map((row) => ({
    label: tabName(row),
    ...(sourceOf(browserUrl(row)) === null ? {} : { note: t("artifact.source") }),
    checked: row.id === column.active,
    run: () => edit((col) => activateTab(col, row.id)),
  }))
  if (column.tabs.length > 1) items.push({ label: t("panel.openTabs"), section: "tabs", children: tabs })
  items.push(
    { label: t("panel.new"), section: "tabs", run: () => edit(newTab) },
    { label: t("panel.close"), section: "tabs", run: () => closeBrowserTab(taskId, tab.id) },
  )
  const view = narrowView.get()
  items.push({
    label: t("layout.narrowViews"),
    section: "views",
    children: narrowViewsFor(bot, hasNoRepo(tasks.find((row) => row.id === taskId))).map((id: NarrowView) => ({
      label: viewName(id),
      checked: id === view,
      run: () => showNarrowView(taskId, tabId, id),
    })),
  })
  return items
}
