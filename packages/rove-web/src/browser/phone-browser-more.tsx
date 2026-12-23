import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { GlassButton } from "@sma1lboy/rove-ui/phone.tsx"
import { useEffect } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { artifactKind, isMedia } from "../artifacts/artifact.ts"
import { editorShown, fileViewKey, notesAsked, showSource, sourceShown } from "../artifacts/file-view-state.ts"
import { canEdit } from "../files/file-source.ts"
import { startEditing } from "../files/start-editing.ts"
import { t } from "../i18n/index.ts"
import { requireChunk } from "../lib/chunk-load.ts"
import { rowsAround } from "../lib/every-row.ts"
import type { AppModel } from "../model.ts"
import { type NarrowView, narrowView, reopened } from "../panels/panel-layout.ts"
import { columnOf } from "../panels/panel-model.ts"
import { closeBrowserTab, editBrowserColumn, showPanel, useTaskPanel } from "../panels/panel-state.ts"
import { narrowViewsFor, showNarrowView, viewName } from "../rail/rail-chrome.tsx"
import { useStore } from "../store.ts"
import { type MenuItem, menu } from "../ui.ts"
import {
  type BrowserColumn,
  type BrowserTab,
  activateTab,
  browserTabLabel,
  browserUrl,
  newTab,
  rereadFileTab,
  stepTab,
} from "./browser-tabs.ts"
import { filePath } from "./browser-url.ts"
import { fileReader } from "./file-home.ts"

export const pageMenu: { items: (() => MenuItem[]) | null } = { items: null }

export const tabName = (tab: BrowserTab): string => browserTabLabel(browserUrl(tab)) || t("panel.browser")

export function usePhoneBrowserTab(taskId: string | undefined): { column: BrowserColumn; tab: BrowserTab } | null {
  const col = columnOf(useTaskPanel(taskId ?? ""), "browser")
  const tab = col?.kind === "browser" ? col.tabs.find((row) => row.id === col.active) : undefined
  return taskId && col?.kind === "browser" && tab ? { column: col, tab } : null
}

export function useLeaveGoneFile(model: AppModel, taskId: string | undefined, tab: BrowserTab | undefined): void {
  const back = useStore(reopened)
  const url = tab && browserUrl(tab)
  useEffect(() => {
    if (!back || !taskId || !url) return
    let live = true
    const ask = async () => {
      const { goneFile } = await requireChunk(import("./gone-file.ts"))
      const gone = await goneFile(model, taskId, url)
      if (!live) return
      reopened.set(false)
      if (gone) showPanel(taskId, "files")
    }
    const off = model.client.onOpen(() => void ask().catch(() => {}))
    return () => {
      live = false
      off()
    }
  }, [model, back, taskId, url])
}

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
  if (path !== null) {
    items.push({ label: t("browser.reload"), run: () => edit((col) => rereadFileTab(col, url, Date.now())) })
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
    if (artifactKind(path) && !isMedia(artifactKind(path))) {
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
    children: narrowViewsFor(bot).map((id: NarrowView) => ({
      label: viewName(id),
      checked: id === view,
      run: () => showNarrowView(taskId, tabId, id),
    })),
  })
  return items
}

export function PhoneBrowserMore(props: { model: AppModel; taskId: string; tabId: string | null; bot: boolean }) {
  const shown = usePhoneBrowserTab(props.taskId)
  if (!shown) return null
  return (
    <GlassButton
      kind="browser-menu"
      label={t("menu.more")}
      onClick={() =>
        menu.set({
          x: 0,
          y: 0,
          fromKeyboard: true,
          items: [
            ...(pageMenu.items?.() ?? []),
            ...phoneBrowserItems(props.taskId, props.tabId, props.bot, shown, rowsAround(props.model, props.taskId)),
          ],
        })
      }
    >
      <Icon name="more" size="lg" />
    </GlassButton>
  )
}
