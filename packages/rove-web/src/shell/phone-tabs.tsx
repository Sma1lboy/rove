import { useState } from "react"
import { isBot } from "../bots/bots.ts"
import { t, useLocale } from "../i18n/index.ts"
import { useRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { usePageNav } from "../mods/pages-host.tsx"
import { useReload } from "../mods/pages-kit.ts"
import { skillMissing } from "../mods/skill-status.ts"
import { chatAtMenu, narrowView } from "../panels/panel-layout.ts"
import { modPane, morePages } from "../rail/phone-rows.ts"
import { openArchive } from "../rail/rail-archive.tsx"
import { type RoutinesReply, routineNeedsYou } from "../routines/routines-data.ts"
import { useStore } from "../store.ts"
import { botGroupFocus, dialog, newSession, page, startNewTask, temporarySession } from "../ui.ts"
import { Icon, type IconName } from "../ui/icon.tsx"
import { type PhoneTab, PhoneTabBar } from "../ui/phone-tabs.tsx"
import { SHEET_LIST, SHEET_SEP, Sheet, SheetRow } from "../ui/sheet.tsx"
import { backToTasks, enterWorkspace, narrowPane, openPage } from "./layout.ts"
import { InboxDialog, openSettings } from "./lazy-views.tsx"

const ROUTINES_POLL_MS = 30_000

/** Back to the open draft, whose folder, engine and attachments are still mounted, or a fresh one. */
export function startOrResume(): void {
  const open = newSession.get()
  if (!open || temporarySession(open)) {
    startNewTask()
    return
  }
  page.set(null)
  botGroupFocus.set(null)
  enterWorkspace()
}

function useRoutinesNeedingYou(model: AppModel): number {
  const [tick] = useReload(ROUTINES_POLL_MS)
  const reply = useRemembered<RoutinesReply>(model.client, "routine.list", undefined, { cue: tick }).value ?? null
  return (reply?.automations ?? []).filter((routine) => routineNeedsYou(reply, routine.id)).length
}

type Tab = "sessions" | "bots" | "new" | "inbox" | "more"
const ICONS: Record<Tab, IconName> = { sessions: "message", bots: "ghost", new: "add", inbox: "inbox", more: "apps" }
const ORDER: readonly Tab[] = ["sessions", "bots", "new", "inbox", "more"]

export function PhoneTabs({ model }: { model: AppModel }) {
  useLocale()
  const pane = useStore(narrowPane)
  const pageOn = useStore(page)
  const draft = useStore(newSession)
  const view = useStore(narrowView)
  const group = useStore(botGroupFocus)
  const payload = useStore(model.tasks)
  const selection = useStore(model.selection)
  const routines = useRoutinesNeedingYou(model)
  const skillGap = useStore(skillMissing).length > 0
  const [more, setMore] = useState(false)
  const task = payload?.tasks.find((row) => row.id === selection.taskId)
  const list = pane === "sidebar"
  const composing = !list && pageOn === null && draft !== null && !temporarySession(draft)
  const bot = isBot(task) || group !== null
  const chat = !list && pageOn === null && draft === null && (bot || view === "chat")
  if (!list && pageOn === null && !composing && !chat) return null
  const current: Tab = more
    ? "more"
    : composing
      ? "new"
      : list
        ? "sessions"
        : pageOn === "bots" || (pageOn === null && bot)
          ? "bots"
          : pageOn === null || pageOn === "sessions" || pageOn === "compare"
            ? "sessions"
            : "more"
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
  const counts: Partial<Record<Tab, number>> = {
    inbox: payload?.attention.filter((row) => row.unread).length ?? 0,
    more: routines,
  }
  const tabs: PhoneTab[] = ORDER.map((id) => ({
    id,
    label: t(`rail.tabs.${id}`),
    icon: ICONS[id],
    active: current === id,
    count: counts[id],
    dot: id === "more" && skillGap,
    lead: id === "new",
    onClick: go[id],
  }))
  return (
    <>
      <div className={chatAtMenu(task, selection.tabId, view) ? "touch:hidden" : "contents"}>
        <PhoneTabBar label={t("rail.tabs.label")} tabs={tabs} />
      </div>
      {more && <MoreSheet model={model} routines={routines} skillGap={skillGap} onClose={() => setMore(false)} />}
    </>
  )
}

function MoreSheet({
  model,
  routines,
  skillGap,
  onClose,
}: { model: AppModel; routines: number; skillGap: boolean; onClose: () => void }) {
  const pages = morePages(usePageNav(model), useStore(model.mods), (key) => {
    modPane.set(key)
    openPage("mods")
  })
  const title = t("rail.tabs.more")
  const row = (key: string, icon: IconName, label: string, run: () => void, close: () => void, note?: string) => (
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
      {note && <span className="flex-none font-sans text-meta font-semibold text-primary tabular-nums">{note}</span>}
    </SheetRow>
  )
  return (
    <Sheet label={title} title={title} onClose={onClose}>
      {(close) => (
        <div className={SHEET_LIST}>
          {pages.map((link) =>
            row(
              link.id,
              link.icon,
              link.label,
              link.id === "mods"
                ? () => {
                    modPane.set(null)
                    link.onOpen()
                  }
                : link.onOpen,
              close,
              link.id === "routines" && routines > 0 ? `${routines}` : undefined,
            ),
          )}
          <hr className={SHEET_SEP} />
          {row("archive", "archive", t("menu.archiveTitle"), () => openArchive(model, []), close)}
          {row(
            "settings",
            "settings",
            t("rail.settings"),
            () => openSettings(model),
            close,
            skillGap ? t("rail.skillCue") : undefined,
          )}
        </div>
      )}
    </Sheet>
  )
}
