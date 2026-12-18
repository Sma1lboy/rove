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
import { botGroupFocus, dialog, newSession, page, startNewTask, temporarySession } from "../ui.ts"
import { Icon, type IconName } from "../ui/icon.tsx"
import { CountBadge } from "../ui/nav-button.tsx"
import { SHEET_LIST, SHEET_SEP, Sheet, SheetRow } from "../ui/sheet.tsx"
import { COMPOSER_FRAME } from "../ui/text.ts"
import { backToTasks, enterWorkspace, narrowPane, openPage } from "./layout.ts"
import { InboxDialog, openSettings } from "./lazy-views.tsx"
import { phoneBarMode, tabsUnderComposer } from "./phone-bar-mode.ts"

export { phoneTabsOn } from "./phone-bar-mode.ts"

const dockOpen = createStore(false)
const HOME_SEED = { ungrouped: true } as const

type Tab = "sessions" | "bots" | "new" | "inbox" | "more"
const TAB_ICON: Record<Tab, IconName> = { sessions: "message", bots: "ghost", new: "add", inbox: "inbox", more: "apps" }
const TABS: readonly Tab[] =
  phoneBarMode === "plus" ? ["sessions", "bots", "new", "inbox", "more"] : ["sessions", "bots", "inbox", "more"]

/** Back to the draft that is already open (its folder, engine and attachments live on), or a new one. */
function startOrResume(): void {
  const open = newSession.get()
  if (!open || temporarySession(open)) return startNewTask()
  page.set(null)
  botGroupFocus.set(null)
  enterWorkspace()
}

export function PhoneDock({ model }: { model: AppModel }) {
  useLocale()
  const pane = useStore(narrowPane)
  const pageOn = useStore(page)
  const drafting = useStore(newSession) !== null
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
  const composing = drafting && !list && pageOn === null
  const chat = !list && pageOn === null && !composing && (group !== null || isBot(task) || view === "chat")
  const active: Tab = more
    ? "more"
    : composing
      ? phoneBarMode === "plus"
        ? "new"
        : "sessions"
      : list || (!pageOn && !isBot(task) && group === null)
        ? "sessions"
        : pageOn === "bots" || isBot(task) || group !== null
          ? "bots"
          : "more"
  if ((composing && !tabsUnderComposer) || (!list && pageOn === null && !chat && !composing)) return null
  const unread = payload?.attention.filter((row) => row.unread).length ?? 0
  const go: Record<Tab, () => void> = {
    sessions: () => {
      page.set(null)
      backToTasks()
    },
    bots: () => openPage("bots"),
    new: startOrResume,
    inbox: () => dialog.set(<InboxDialog model={model} />),
    more: () => setMore(true),
  }
  if (open && list) return null
  return (
    <>
      <div className="relative flex flex-none flex-col bg-background pb-[max(4px,env(safe-area-inset-bottom))]">
        {list && phoneBarMode !== "plus" && (
          <button
            type="button"
            className={`mx-4 mt-1.5 mb-1 flex h-12 cursor-text items-center gap-2 px-3.5 text-left ${COMPOSER_FRAME}`}
            data-dock-input
            onClick={() => (phoneBarMode === "sheet" ? dockOpen.set(true) : startOrResume())}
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
          {TABS.map((tab) => (
            <button
              key={tab}
              type="button"
              aria-label={t(`rail.tabs.${tab}`)}
              aria-current={active === tab ? "page" : undefined}
              className={`relative grid h-10 w-15 cursor-pointer place-items-center rounded-full transition-colors ${active === tab ? "bg-secondary text-foreground" : "text-muted-foreground"}`}
              data-tab={tab}
              onClick={go[tab]}
            >
              <Icon name={TAB_ICON[tab]} size="lg" className={tab === "new" ? "text-primary" : undefined} />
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
