/** @jsxImportSource @opentui/react */

import type { BoxRenderable } from "@opentui/core"
import { useRenderer } from "@opentui/react"
import { formatChord } from "@sma1lboy/rove-client/keys/chord-glyphs.ts"
import { legendCap } from "@sma1lboy/rove-client/keys/help-groups.ts"
import type { TranscriptOrigin } from "@sma1lboy/rove-core/engine/history/task-transcript.ts"
import { tabSessionId } from "@sma1lboy/rove-core/engine/session/session-handoff-plan.ts"
import type { TerminalTab } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { type ReactNode, useRef, useState } from "react"
import { copyTextToSystemClipboard } from "../../../../tui/lib/clipboard-copy"
import { tabAddress } from "../../../../tui/lib/task-actions"
import {
  type TabStripMenuAction,
  type TabStripMenuItem,
  tabStripMenuItems,
} from "../../../../tui/workspace/tab-strip-menu"
import { useKV } from "../../../context/kv"
import { useNotifications } from "../../../context/notifications"
import { useT } from "../../../i18n"
import { useBindings } from "../../../lib/keymap"
import { useGlobalMouseDown } from "../../../lib/use-global-mouse-down"
import { ContextMenu } from "../../../ui/context-menu"
import { useDialog } from "../../../ui/dialog"
import { DialogConfirm } from "../../../ui/dialog-confirm"
import { closeOtherTaskTabs } from "../terminal-tabs-close"

export interface TabStripMenuDeps {
  readonly origin?: TranscriptOrigin
  readonly taskId: string
  readonly vendor: VendorId
  readonly worktree: string
  readonly tabs: readonly TerminalTab[]
  readonly activeId: string
  readonly select: (tabId: string) => void
  readonly rename: () => void
  readonly continueEngine: () => void
  readonly closeActive: () => void
}

interface OpenMenu {
  readonly tabId: string
  readonly items: readonly TabStripMenuItem[]
  readonly x: number
  readonly y: number
}

export interface TabStripMenu {
  readonly anchorRef: (box: BoxRenderable | null) => void
  readonly openForTab: (tabId: string, x: number, y: number) => void
  readonly overlay: ReactNode
}

async function confirmAndCloseOtherTabs(
  deps: TabStripMenuDeps,
  dialog: ReturnType<typeof useDialog>,
  kv: ReturnType<typeof useKV>,
  notif: ReturnType<typeof useNotifications>,
  t: ReturnType<typeof useT>,
  tabId: string,
): Promise<void> {
  const count = deps.tabs.length - 1
  if (count < 1) return
  const ok = await DialogConfirm.show(
    dialog,
    t("terminal.tab.closeOthersTitle"),
    t("terminal.tab.closeOthersBody", { count: String(count) }),
    t("terminal.tab.closeOthersCancel"),
    t("terminal.tab.closeOthersConfirm"),
    { danger: true },
  )
  if (ok !== true) return
  if (closeOtherTaskTabs(kv, deps.taskId, tabId) === 0)
    notif.notify({ kind: "error", taskId: deps.taskId, tabId, title: t("terminal.tab.tabGone") })
}

async function copyTabText(
  taskId: string,
  tabId: string,
  text: string,
  doneKey: string,
  renderer: ReturnType<typeof useRenderer>,
  notif: ReturnType<typeof useNotifications>,
  t: ReturnType<typeof useT>,
): Promise<void> {
  const copied = await copyTextToSystemClipboard(text, (payload) => renderer?.copyToClipboardOSC52(payload))
  notif.notify({
    kind: copied ? "done" : "error",
    taskId,
    tabId,
    title: copied ? t(doneKey, { text }) : t("tasks.toast.copyFailed"),
  })
}

async function copyTabSessionId(
  deps: TabStripMenuDeps,
  tabId: string,
  renderer: ReturnType<typeof useRenderer>,
  notif: ReturnType<typeof useNotifications>,
  t: ReturnType<typeof useT>,
): Promise<void> {
  const tab = deps.tabs.find((candidate) => candidate.id === tabId)
  if (tab?.kind !== "engine") return
  const sessionId = await tabSessionId(tab, tab.vendor ?? deps.vendor, deps.worktree, deps.origin)
  if (sessionId) await copyTabText(deps.taskId, tabId, sessionId, "tasks.toast.copiedSession", renderer, notif, t)
  else
    notif.notify({
      kind: "error",
      taskId: deps.taskId,
      tabId,
      title: t("terminal.tab.noSessionYet"),
      hint: t("terminal.tab.noSessionYetHint"),
    })
}

export function useTabStripMenu(deps: TabStripMenuDeps): TabStripMenu {
  const t = useT()
  const kv = useKV()
  const notif = useNotifications()
  const dialog = useDialog()
  const renderer = useRenderer()
  const anchor = useRef<BoxRenderable | null>(null)
  const [openMenu, setMenu] = useState<OpenMenu | null>(null)
  const menu = openMenu?.tabId === deps.activeId && deps.tabs.some((tab) => tab.id === openMenu.tabId) ? openMenu : null
  if (openMenu && !menu) setMenu(null)
  const [cursor, setCursor] = useState(0)
  const close = (): void => setMenu(null)

  const openForTab = (tabId: string, x: number, y: number): void => {
    const tab = deps.tabs.find((candidate) => candidate.id === tabId)
    if (!tab) return
    deps.select(tabId)
    const box = anchor.current
    setMenu({ tabId, items: tabStripMenuItems(tab, deps.tabs.length), x: x - (box?.x ?? 0), y: y - (box?.y ?? 0) })
    setCursor(0)
  }

  useGlobalMouseDown(menu !== null, close)

  const fire = (action: TabStripMenuAction | undefined): void => {
    if (!menu || action === undefined) return
    const tabId = menu.tabId
    setMenu(null)
    if (action === "rename") deps.rename()
    else if (action === "continueEngine") deps.continueEngine()
    else if (action === "close") deps.closeActive()
    else if (action === "closeOthers") void confirmAndCloseOtherTabs(deps, dialog, kv, notif, t, tabId)
    else if (action === "copySessionId") void copyTabSessionId(deps, tabId, renderer, notif, t)
    else
      void copyTabText(deps.taskId, tabId, tabAddress(deps.taskId, tabId), "tasks.toast.copiedTab", renderer, notif, t)
  }

  const move = (delta: 1 | -1): void => {
    const count = menu?.items.length ?? 0
    if (count > 0) setCursor((prev) => (prev + delta + count) % count)
  }

  useBindings(() => ({
    enabled: menu !== null,
    bindings: [
      { key: "up", cmd: () => move(-1) },
      { key: "k", cmd: () => move(-1) },
      { key: "down", cmd: () => move(1) },
      { key: "j", cmd: () => move(1) },
      { key: "return", cmd: () => fire(menu?.items[cursor]?.action) },
      { key: "escape", cmd: close },
    ],
  }))

  const overlay = menu ? (
    <ContextMenu
      entries={menu.items.map((item) => {
        const cap = item.bindingId ? legendCap(item.bindingId) : undefined
        return {
          id: item.action,
          label: t(item.labelKey),
          danger: item.danger,
          cap: cap ? formatChord(cap) : undefined,
        }
      })}
      cursor={cursor}
      x={menu.x}
      y={menu.y}
      dims={{ width: anchor.current?.width ?? 0, height: anchor.current?.height ?? 0 }}
      onPick={(id) => fire(menu.items.find((item) => item.action === id)?.action)}
      onHover={setCursor}
    />
  ) : null

  return {
    anchorRef: (box) => {
      anchor.current = box
    },
    openForTab,
    overlay,
  }
}
