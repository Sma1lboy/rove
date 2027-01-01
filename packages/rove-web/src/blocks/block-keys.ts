import { activateTab } from "../browser/browser-tabs.ts"
import { leaveField } from "../keys/esc-interrupt.ts"
import type { AppModel } from "../model.ts"
import { PANEL_KINDS, type PanelKind } from "../panels/panel-model.ts"
import { closeBrowserTab, closePanelColumn, editBrowserColumn } from "../panels/panel-state.ts"
import { isNarrow } from "../shell/layout.ts"
import { scheduleWorkspaceFocus } from "../shell/pane-focus.ts"
import { closeTabAsking } from "../split/split-actions.tsx"
import { activate, leafWith, remove } from "./block-model.ts"
import { blocksOf, editBlocks, focusedTabs } from "./block-state.ts"

const sessionTab = (id: string): string | null =>
  id.startsWith("chat:") || id.startsWith("term:") ? id.slice(5) : null

export function pickTab(model: AppModel, taskId: string, id: string): void {
  editBlocks(taskId, (now) => activate(now, id))
  const tab = sessionTab(id)
  if (tab && model.tabs.get()[taskId]?.some((row) => row.id === tab)) model.select(taskId, tab)
  else if (id.startsWith("page:")) editBrowserColumn(taskId, (col) => activateTab(col, id.slice(5)))
}

export function closeTab(model: AppModel, taskId: string, id: string): void {
  const tab = sessionTab(id)
  if (id.startsWith("page:")) closeBrowserTab(taskId, id.slice(5))
  else if (id.startsWith("term:") && leafWith(blocksOf(taskId), `chat:${tab}`))
    editBlocks(taskId, (now) => remove(now, id))
  else if (tab) closeTabAsking(model, taskId, tab)
  else if ((PANEL_KINDS as readonly string[]).includes(id)) closePanelColumn(taskId, id as PanelKind)
}

function held(model: AppModel) {
  const { taskId } = model.selection.get()
  const at = taskId && !isNarrow() ? focusedTabs(taskId) : null
  return taskId && at && at.tabs.length > 0 ? { taskId, ...at } : null
}

export const blockTabs = (model: AppModel): readonly string[] | null => held(model)?.tabs ?? null

export function gotoBlockTab(model: AppModel, index: number): boolean {
  const at = held(model)
  const id = at?.tabs[index]
  if (at && id) {
    const moves = id !== at.active
    if (moves) leaveField()
    pickTab(model, at.taskId, id)
    if (moves && sessionTab(id)) scheduleWorkspaceFocus()
  }
  return at !== null
}

export function stepBlockTab(model: AppModel, by: 1 | -1): boolean {
  const at = held(model)
  if (!at) return false
  const from = at.active ? at.tabs.indexOf(at.active) : 0
  return gotoBlockTab(model, (from + by + at.tabs.length) % at.tabs.length)
}

export function closeBlockTab(model: AppModel): boolean {
  const at = held(model)
  if (at?.active) closeTab(model, at.taskId, at.active)
  return at !== null
}
