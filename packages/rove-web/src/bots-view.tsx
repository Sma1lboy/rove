import { IconDots, IconPlus, IconSearch } from "@tabler/icons-react"
import { useEffect, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { BotAvatar } from "./bot-avatar.tsx"
import { BotDecisions } from "./bot-decisions.tsx"
import { botDetails, botDirectory } from "./bot-directory.ts"
import { workerErrorBadge } from "./bot-working.tsx"
import { openNewBot } from "./bots-dialog.tsx"
import { botAction, botNeedsCount, loadBotFace } from "./bots.ts"
import { t } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { useCopy, usePageFocus, usePageKeys } from "./pages-kit.ts"
import { openMenu } from "./rail-view.tsx"
import { botManagementItems } from "./row-actions.tsx"
import { useStore } from "./store.ts"
import { archiveFlow } from "./task-flows.tsx"
import { tc } from "./tui-copy.ts"
import { page } from "./ui.ts"
import { BOT_AVATAR, BOT_AVATAR_HERO, BOT_ROW_TEXT } from "./ui/bot.ts"
import { Button } from "./ui/button.tsx"
import { EASE_COLORS } from "./ui/motion.tsx"
import { PAGE_SCROLL, PAGE_TITLE, PG_TOP } from "./ui/page.ts"
import { SETTINGS_SEARCH_ICON, SETTINGS_SEARCH_WRAP, TOOLBAR_SEARCH_INPUT } from "./ui/settings.ts"
import { Tabs } from "./ui/tabs.tsx"
import { TOOLBAR_HEIGHT } from "./ui/toolbar.ts"

function BotRow({ model, task, asks }: { model: AppModel; task: TaskRow; asks: number }) {
  const action = botAction(task.rowStatus?.kind, asks)
  const error = workerErrorBadge(task)
  const state = asks ? t("bots.asks", { count: asks }) : (error?.label ?? t(`bots.${action}`))
  const manage = t("bots.actions", { name: task.label })
  useEffect(() => {
    if (task.archived) void loadBotFace(model, task.id)
  }, [model, task.archived, task.id])
  const info = botDetails(task)
  const identity = (
    <>
      <BotAvatar task={task} action={action} className={`${BOT_AVATAR} size-12`} />
      <span className={`${BOT_ROW_TEXT} gap-1`}>
        <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <strong className="truncate text-title">{task.label}</strong>
          {!task.archived && (
            <span
              className={`max-w-full text-meta ${error?.tone ?? (action === "waiting" ? "text-warning" : action === "working" ? "text-accent" : "text-muted")}`}
            >
              {state}
            </span>
          )}
        </span>
        <span className="truncate font-mono text-meta text-subtle" title={info}>
          {info}
        </span>
      </span>
    </>
  )
  const row = "flex min-w-0 flex-1 items-center gap-3 py-3 text-left"
  return (
    <li className="flex items-center gap-2 border-b-hairline border-line last:border-0">
      {task.archived ? (
        <>
          <div className={row}>{identity}</div>
          <Button variant="compact" title={tc("tasks", "menu.showBot")} onClick={() => void archiveFlow(model, task)}>
            {t("bots.restore")}
          </Button>
        </>
      ) : (
        <>
          <Button
            variant="row"
            className={`${row} ${EASE_COLORS} rounded-sm hover:bg-hover active:scale-99 motion-reduce:active:scale-none`}
            onClick={() => {
              page.set(null)
              model.select(task.id)
            }}
          >
            {identity}
          </Button>
          <Button
            variant="icon"
            className="shrink-0 touch:size-10"
            aria-label={manage}
            title={manage}
            aria-haspopup="menu"
            onClick={(e) => openMenu(e, botManagementItems(model, task))}
          >
            <IconDots aria-hidden="true" />
          </Button>
        </>
      )}
    </li>
  )
}

export function BotsView({ model }: { model: AppModel }) {
  const payload = useStore(model.tasks)
  const { common } = useCopy()
  const root = usePageFocus()
  const [tab, setTab] = useState<"visible" | "hidden">("visible")
  const [query, setQuery] = useState("")
  const { visible, hidden, empty, term, rows } = botDirectory(payload, tab, query)
  usePageKeys((e) => {
    if (e.key !== "Escape" && e.key !== "q" && !(e.ctrlKey && e.key === "c")) return false
    page.set(null)
    return true
  })
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: the page takes focus for page navigation
    <div className={`group/pane ${PAGE_SCROLL}`} tabIndex={0} ref={root}>
      <div className="mx-auto max-w-3xl">
        <div className={`${PG_TOP} items-center`}>
          <h1 className={PAGE_TITLE}>{t("bots.manager")}</h1>
          <Button variant="filled" className="gap-1.5" onClick={() => openNewBot(model)}>
            <IconPlus className="size-3.5" aria-hidden="true" />
            {t("bots.fresh")}
          </Button>
        </div>
        {!payload ? (
          <p>{common.loading}</p>
        ) : empty ? (
          <div className="mt-16 flex flex-col items-center gap-2 text-center">
            <BotAvatar task={{ repo: "rove" }} className={BOT_AVATAR_HERO} followEyes />
            <strong>{t("bots.first")}</strong>
            <span className="max-w-72 text-muted">{t("bots.intro")}</span>
          </div>
        ) : (
          <>
            {tab === "visible" && <BotDecisions model={model} payload={payload} />}
            <div
              data-align-controls
              className="mt-4 flex flex-wrap items-center justify-between gap-3 border-b-hairline border-line pb-3"
            >
              <Tabs
                className={TOOLBAR_HEIGHT}
                boxed
                tabs={[
                  { id: "visible", label: `${t("bots.visible")} ${visible}` },
                  { id: "hidden", label: `${t("bots.hidden")} ${hidden}` },
                ]}
                value={tab}
                onChange={setTab}
              />
              <div className={`${SETTINGS_SEARCH_WRAP} w-60 narrow:w-full`}>
                <IconSearch className={SETTINGS_SEARCH_ICON} aria-hidden="true" />
                <input
                  type="search"
                  className={TOOLBAR_SEARCH_INPUT}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t("bots.search")}
                  aria-label={t("bots.search")}
                />
              </div>
            </div>
            {rows.length ? (
              <ul key={tab} className="m-0 list-none p-0 motion-safe:animate-blur-in">
                {rows.map((task) => (
                  <BotRow
                    key={task.id}
                    task={task}
                    model={model}
                    asks={task.archived ? 0 : botNeedsCount(task, payload.tasks, payload.gates)}
                  />
                ))}
              </ul>
            ) : (
              <output className="block my-10 text-center text-muted">
                {t(term ? "bots.noMatch" : tab === "hidden" ? "bots.noHidden" : "bots.noVisible")}
              </output>
            )}
          </>
        )}
      </div>
    </div>
  )
}
