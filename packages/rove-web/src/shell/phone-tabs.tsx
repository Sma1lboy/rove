import { useEffect, useState } from "react"
import { isBot } from "../bots/bots.ts"
import { t, useLocale } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { usePageNav } from "../mods/pages-host.tsx"
import { newTaskMode } from "../new-session/new-session-draft.ts"
import { StartComposer } from "../new-session/new-session-view.tsx"
import { narrowView } from "../panels/panel-layout.ts"
import { openArchive } from "../rail/rail-archive.tsx"
import { createStore, useStore } from "../store.ts"
import { botGroupFocus, dialog, newSession, page, startNewTask } from "../ui.ts"
import { Icon, type IconName } from "../ui/icon.tsx"
import { CountBadge } from "../ui/nav-button.tsx"
import { SHEET_LIST, SHEET_SEP, Sheet, SheetRow } from "../ui/sheet.tsx"
import { COMPOSER_FRAME } from "../ui/text.ts"
import { backToTasks, narrowPane, openPage } from "./layout.ts"
import { InboxDialog, openSettings } from "./lazy-views.tsx"

// ponytail: prototype switch for the phone bottom bar (round 3 proposal); `?bar=sheet|page|off`, remembered per browser.
type BarMode = "sheet" | "page" | "off"
const BAR_KEY = "rove.web.phoneBar"
function readMode(): BarMode {
  if (typeof window === "undefined") return "off"
  const asked = new URLSearchParams(window.location.search).get("bar")
  const valid = (v: string | null): v is BarMode => v === "sheet" || v === "page" || v === "off"
  try {
    if (valid(asked)) localStorage.setItem(BAR_KEY, asked)
    const kept = localStorage.getItem(BAR_KEY)
    return valid(kept) ? kept : "sheet"
  } catch {
    return valid(asked) ? asked : "sheet"
  }
}
export const phoneBarMode: BarMode = readMode()
export const phoneTabsOn = phoneBarMode !== "off"

const dockOpen = createStore(false)
const HOME_SEED = { ungrouped: true } as const

type Tab = "sessions" | "bots" | "inbox" | "more"
const TAB_ICON: Record<Tab, IconName> = { sessions: "message", bots: "ghost", inbox: "inbox", more: "apps" }

export function PhoneDock({ model }: { model: AppModel }) {
  useLocale()
  const pane = useStore(narrowPane)
  const pageOn = useStore(page)
  const composing = useStore(newSession) !== null
  const view = useStore(narrowView)
  const group = useStore(botGroupFocus)
  const open = useStore(dockOpen)
  const payload = useStore(model.tasks)
  const selected = useStore(model.selection).taskId
  const [more, setMore] = useState(false)
  useEffect(() => {
    if (pane !== "sidebar") dockOpen.set(false)
  }, [pane])
  const task = payload?.tasks.find((row) => row.id === selected)
  const list = pane === "sidebar"
  const chat = !list && pageOn === null && !composing && (group !== null || isBot(task) || view === "chat")
  const active: Tab = more
    ? "more"
    : list || (!pageOn && !isBot(task) && group === null)
      ? "sessions"
      : pageOn === "bots" || isBot(task) || group !== null
        ? "bots"
        : "more"
  if (composing || (!list && pageOn === null && !chat)) return null
  const unread = payload?.attention.filter((row) => row.unread).length ?? 0
  const go: Record<Tab, () => void> = {
    sessions: () => {
      page.set(null)
      backToTasks()
    },
    bots: () => openPage("bots"),
    inbox: () => dialog.set(<InboxDialog model={model} />),
    more: () => setMore(true),
  }
  if (open && list) return null
  return (
    <>
      <div className="relative flex flex-none flex-col bg-background pb-[max(4px,env(safe-area-inset-bottom))]">
        {list && (
          <button
            type="button"
            className={`mx-3 mt-1.5 flex h-12 cursor-text items-center gap-2 px-3.5 text-left ${COMPOSER_FRAME}`}
            data-dock-input
            onClick={() => (phoneBarMode === "page" ? startNewTask() : dockOpen.set(true))}
          >
            <Icon name="add" size="md" className="flex-none text-primary" />
            <span className="min-w-0 flex-1 truncate font-sans text-title text-muted-foreground">
              {t("rail.tabs.start")}
            </span>
            <span className="flex-none font-mono text-[11px] tracking-[0.04em] text-subtle-foreground uppercase">
              {t(`rail.newTaskMode.${newTaskMode()}`)}
            </span>
          </button>
        )}
        <nav className="flex items-center justify-around px-3 pt-1.5 keyboard:hidden" data-phone-tabs>
          {(Object.keys(TAB_ICON) as Tab[]).map((tab) => (
            <button
              key={tab}
              type="button"
              aria-label={t(`rail.tabs.${tab}`)}
              aria-current={active === tab ? "page" : undefined}
              className={`relative grid h-10 w-15 cursor-pointer place-items-center rounded-full transition-colors ${active === tab ? "bg-secondary text-foreground" : "text-muted-foreground"}`}
              data-tab={tab}
              onClick={go[tab]}
            >
              <Icon name={TAB_ICON[tab]} size="lg" />
              {tab === "inbox" && unread > 0 && <CountBadge count={unread} />}
            </button>
          ))}
        </nav>
      </div>
      {more && <MoreSheet model={model} onClose={() => setMore(false)} />}
    </>
  )
}

export function PhoneDockSheet({ model }: { model: AppModel }) {
  const open = useStore(dockOpen)
  const list = useStore(narrowPane) === "sidebar"
  if (!open || !list) return null
  return (
    <>
      <button
        type="button"
        aria-label={t("dialog.close")}
        className="absolute inset-0 z-3 col-1 row-1 cursor-default bg-[color-mix(in_srgb,var(--ink)_18%,transparent)] motion-safe:animate-fade-in"
        onClick={() => dockOpen.set(false)}
      />
      <div
        className="absolute inset-x-0 bottom-0 z-4 col-1 row-1 flex max-h-[85%] flex-col rounded-t-lg bg-background pt-3 pb-[max(4px,env(safe-area-inset-bottom))] shadow-popover motion-safe:animate-fade-in"
        data-dock-composer
      >
        <StartComposer model={model} seed={HOME_SEED} docked />
      </div>
    </>
  )
}

function MoreSheet({ model, onClose }: { model: AppModel; onClose: () => void }) {
  const pages = usePageNav(model).filter((link) => link.id !== "bots")
  const title = t("rail.tabs.more")
  const row = (key: string, icon: IconName, label: string, run: () => void, close: () => void) => (
    <SheetRow
      key={key}
      data-more-row={key}
      onClick={() => {
        close()
        run()
      }}
    >
      <Icon name={icon} size="md" className="flex-none text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate">{label}</span>
    </SheetRow>
  )
  return (
    <Sheet label={title} title={title} onClose={onClose}>
      {(close) => (
        <div className={SHEET_LIST}>
          {pages.map((link) => row(link.id, link.icon, link.label, link.onOpen, close))}
          <hr className={SHEET_SEP} />
          {row("archive", "archive", t("menu.archiveTitle"), () => openArchive(model, []), close)}
          {row("settings", "settings", t("rail.settings"), () => openSettings(model), close)}
        </div>
      )}
    </Sheet>
  )
}
