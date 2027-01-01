import { Dots } from "@sma1lboy/rove-ui/dots.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { GlassButton } from "@sma1lboy/rove-ui/phone.tsx"
import { useEffect, useReducer, useRef, useState } from "react"
import { t } from "../i18n/index.ts"
import { requireChunk } from "../lib/chunk-load.ts"
import { rowsAround } from "../lib/every-row.ts"
import type { AppModel } from "../model.ts"
import { forgetTrail, reopened } from "../panels/panel-layout.ts"
import { columnOf } from "../panels/panel-model.ts"
import { showPanel, useTaskPanel } from "../panels/panel-state.ts"
import { narrowPane } from "../shell/layout.ts"
import { panels } from "../shell/lazy-views.tsx"
import { useStore } from "../store.ts"
import { type MenuItem, menu } from "../ui.ts"
import { type BrowserColumn, type BrowserTab, browserTabLabel, browserUrl } from "./browser-tabs.ts"

const pageMenu: { items: (() => MenuItem[]) | null } = { items: null }

export function usePageMenu(on: boolean, menu: () => MenuItem[]): void {
  const now = useRef(menu)
  now.current = menu
  useEffect(() => {
    if (!on) return
    const items = () => now.current()
    pageMenu.items = items
    return () => {
      if (pageMenu.items === items) pageMenu.items = null
    }
  }, [on])
}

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
      if (!gone) return
      showPanel(taskId, "files")
      forgetTrail()
    }
    const off = model.client.onOpen(() => void ask().catch(() => {}))
    return () => {
      live = false
      off()
    }
  }, [model, back, taskId, url])
}

export function PhoneBrowserMore(props: { model: AppModel; taskId: string; tabId: string | null; bot: boolean }) {
  const shown = usePhoneBrowserTab(props.taskId)
  const [asked, setAsked] = useState(false)
  const [, loaded] = useReducer((n: number) => n + 1, 0)
  const pane = useStore(narrowPane)
  const open = () => {
    if (!panels.mod || !shown) return
    const { model, taskId, tabId, bot } = props
    const own = panels.mod.phoneBrowserItems(taskId, tabId, bot, shown, rowsAround(model, taskId))
    menu.set({ x: 0, y: 0, fromKeyboard: true, items: [...(pageMenu.items?.() ?? []), ...own] })
  }
  useEffect(() => {
    if (!asked) return
    if (pane !== "workspace") return setAsked(false)
    if (panels.mod) {
      const timer = setTimeout(() => {
        setAsked(false)
        open()
      })
      return () => clearTimeout(timer)
    }
    let live = true
    void panels.load().then(
      () => live && loaded(),
      () => live && setAsked(false),
    )
    return () => {
      live = false
    }
  })
  if (!shown) return null
  return (
    <GlassButton kind="browser-menu" label={t("menu.more")} onClick={() => (panels.mod ? open() : setAsked(true))}>
      {asked ? <Dots /> : <Icon name="more" size="lg" />}
    </GlassButton>
  )
}
