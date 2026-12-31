import { legendCap } from "@sma1lboy/rove-client/keys/help-groups.ts"
import type { SplitView, TabRow } from "rove-bridge/protocol"
import { showEngineTerminal } from "../blocks/block-terminal.ts"
import { chatsAsBot } from "../bots/bots.ts"
import { t } from "../i18n/index.ts"
import { leaveField } from "../keys/esc-interrupt.ts"
import { terminalText } from "../keys/keymap-text.ts"
import { prefixHint } from "../keys/user-keys.ts"
import { rowOf } from "../lib/every-row.ts"
import { requestErrorText } from "../lib/request-error.ts"
import { type AppModel, preferredTab } from "../model.ts"
import { tabLabel } from "../rail/rail.ts"
import { createStore } from "../store.ts"
import { streamKey } from "../terminal/term-contract.ts"
import { termFor } from "../terminal/term-control.ts"
import { type MenuItem, dialog, toast } from "../ui.ts"
import { ConfirmDialog, TextDialog } from "../ui/controls/dialogs.tsx"
import { hasLivePane, hostsEngine, isSplit, leafNames, leafSignature, leavesOf } from "./split-model.ts"
import { tabAtWork } from "./tab-at-menu.ts"

export const activeLeaves = createStore<Readonly<Record<string, { readonly sig: string; readonly leaf: string }>>>({})

export function activeLeafOf(taskId: string, tab: TabRow, split: SplitView): string {
  const saved = activeLeaves.get()[`${taskId}::${tab.id}`]
  return saved && saved.sig === leafSignature(split) && leavesOf(split.root).some((l) => l.id === saved.leaf)
    ? saved.leaf
    : split.activeLeafId
}

export function setActiveLeaf(taskId: string, tabId: string, split: SplitView, leaf: string): void {
  activeLeaves.set({ ...activeLeaves.get(), [`${taskId}::${tabId}`]: { sig: leafSignature(split), leaf } })
}

export function focusLeaf(taskId: string, tab: TabRow, split: SplitView, leaf: string): void {
  setActiveLeaf(taskId, tab.id, split, leaf)
  termFor(streamKey(taskId, tab.id, leaf))?.focus()
}

export function selectPane(model: AppModel, taskId: string, tabId: string | null, pane?: string): void {
  leaveField()
  model.select(taskId, tabId)
  if (!tabId || !pane) return
  const show = () => {
    const split = model.tabs.get()[taskId]?.find((row) => row.id === tabId)?.split
    if (split && leavesOf(split.root).some((leaf) => leaf.id === pane)) setActiveLeaf(taskId, tabId, split, pane)
  }
  if (model.tabs.get()[taskId]) {
    show()
    return
  }
  const stop = model.tabs.subscribe(() => {
    if (!model.tabs.get()[taskId]) return
    stop()
    show()
  })
}

const chatOnly = (model: AppModel, taskId: string): boolean => chatsAsBot(rowOf(model, taskId))

export function selectedTab(model: AppModel): { taskId: string; tab: TabRow } | null {
  const { taskId, tabId } = model.selection.get()
  const tab = taskId && !chatOnly(model, taskId) ? model.tabs.get()[taskId]?.find((row) => row.id === tabId) : undefined
  return taskId && tab ? { taskId, tab } : null
}

interface SplitReply {
  readonly leaf: string
  readonly changed: boolean
  readonly split: SplitView | null
}

export async function editSplit(
  model: AppModel,
  args: Record<string, unknown>,
  after?: (reply: SplitReply) => void,
): Promise<void> {
  try {
    /* act-ok: 3 split action waits for the reply */
    const reply = await model.client.request<SplitReply>("tab.split", args)
    if (typeof args.taskId === "string") await model.refreshTabsNow(args.taskId)
    after?.(reply)
  } catch (err) {
    toast(err instanceof Error ? err.message : String(err), "error")
  }
}

export function splitLeaf(
  model: AppModel,
  taskId: string,
  tab: TabRow,
  direction: "right" | "down",
  leaf?: string,
): void {
  if (chatOnly(model, taskId)) return
  const from = leaf ?? (tab.split ? activeLeafOf(taskId, tab, tab.split) : "leaf-1")
  model.select(taskId, tab.id)
  showEngineTerminal(taskId, tab.id)
  const size = termFor(streamKey(taskId, tab.id, from))?.size()
  void editSplit(model, { taskId, tabId: tab.id, action: "open", direction, leafId: from, ...size }, (reply) => {
    if (!reply.changed) toast(t("layout.splitTooSmall"), "error")
    else if (reply.split) {
      leaveField()
      setActiveLeaf(taskId, tab.id, reply.split, reply.leaf)
    }
  })
}

export function closeTabAsking(model: AppModel, taskId: string, tabId: string): void {
  const tab = model.tabs.get()[taskId]?.find((row) => row.id === tabId)
  const close = () => model.closeTab(taskId, tabId)
  if (!tabAtWork(rowOf(model, taskId), tab ?? { id: tabId })) {
    void close().catch((e) => toast(requestErrorText(e), "error"))
    return
  }
  dialog.set(
    <ConfirmDialog
      title={t("confirm.closeTabTitle", { tab: tab?.title ?? tab?.engineName ?? tabId })}
      body={t("confirm.closeTabBody")}
      confirmLabel={t("menu.closeTab")}
      onConfirm={close}
    />,
  )
}

export function closeLeaf(model: AppModel, taskId: string, tab: TabRow, leaf: string): void {
  const split = tab.split
  const before = split ? activeLeafOf(taskId, tab, split) : leaf
  const close = () =>
    editSplit(model, { taskId, tabId: tab.id, action: "close", leafId: leaf }, (reply) => {
      const next = reply.split
      if (!next) return
      const keep = before !== leaf && leavesOf(next.root).some((l) => l.id === before)
      setActiveLeaf(taskId, tab.id, next, keep ? before : next.activeLeafId)
    })
  if (!split || !hostsEngine(tab, split, leaf) || !tabAtWork(rowOf(model, taskId), tab)) {
    void close()
    return
  }
  dialog.set(
    <ConfirmDialog
      title={t("confirm.closePaneTitle", { pane: leafNames(split, tabLabel(tab)).get(leaf) ?? leaf })}
      body={t("confirm.closePaneBody")}
      confirmLabel={t("menu.closePane")}
      onConfirm={close}
    />,
  )
}

export function renameLeaf(model: AppModel, taskId: string, tab: TabRow, leaf: string): void {
  const split = tab.split
  if (!split) return
  dialog.set(
    <TextDialog
      title={terminalText("split.renameTitle")}
      initial={leafNames(split, tabLabel(tab)).get(leaf) ?? ""}
      allowEmpty
      submitLabel={t("dialog.save")}
      onSubmit={(title) => editSplit(model, { taskId, tabId: tab.id, action: "rename", leafId: leaf, title })}
    />,
  )
}

export function paneEdits(model: AppModel, taskId: string, tab: TabRow, leaf: string): MenuItem[] {
  return [
    {
      label: t("menu.renamePane"),
      section: "split",
      key: legendCap("workspace.split.rename") ?? undefined,
      run: () => renameLeaf(model, taskId, tab, leaf),
    },
    {
      label: t("menu.closePane"),
      section: "split",
      key: prefixHint("workspace.split.close") || undefined,
      run: () => closeLeaf(model, taskId, tab, leaf),
    },
  ]
}

function splitItems(model: AppModel, taskId: string, tab: TabRow, target: string): MenuItem[] {
  return [
    {
      label: t("menu.splitRight"),
      section: "split",
      key: legendCap("workspace.split.right") ?? undefined,
      run: () => splitLeaf(model, taskId, tab, "right", target),
    },
    {
      label: t("menu.splitDown"),
      section: "split",
      key: legendCap("workspace.split.down") ?? undefined,
      run: () => splitLeaf(model, taskId, tab, "down", target),
    },
  ]
}

export function splitMenu(model: AppModel, taskId: string, tab: TabRow, leaf?: string): MenuItem[] {
  if (chatOnly(model, taskId)) return []
  const split = tab.split
  const target = leaf ?? (split ? activeLeafOf(taskId, tab, split) : "leaf-1")
  return [...splitItems(model, taskId, tab, target), ...(isSplit(split) ? paneEdits(model, taskId, tab, target) : [])]
}

export function taskSplitItems(model: AppModel, taskId: string): MenuItem[] {
  const tabs = model.tabs.get()[taskId] ?? []
  const shown = model.selection.get()
  const tab = (shown.taskId === taskId ? tabs.find((row) => row.id === shown.tabId) : undefined) ?? preferredTab(tabs)
  if (!tab || chatOnly(model, taskId) || !hasLivePane(tab)) return []
  return splitItems(model, taskId, tab, tab.split ? activeLeafOf(taskId, tab, tab.split) : "leaf-1")
}
