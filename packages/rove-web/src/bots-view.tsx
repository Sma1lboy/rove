import type { BotGroup } from "@sma1lboy/rove-core/bots/group.ts"
import { IconDots, IconPlus } from "@tabler/icons-react"
import { type ReactNode, useEffect, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { BotAvatar } from "./bot-avatar.tsx"
import { botDetails, botDirectory } from "./bot-directory.ts"
import { GroupChat } from "./bot-group-chat.tsx"
import { GroupDialog, canGroup } from "./bot-group-dialog.tsx"
import { workerErrorBadge } from "./bot-working.tsx"
import { openNewBot } from "./bots-dialog.tsx"
import { botAction, botNeedsCount, botStatusLabel, loadBotFace } from "./bots.ts"
import { t } from "./i18n/index.ts"
import { InboxDialog } from "./lazy-views.tsx"
import type { AppModel } from "./model.ts"
import { usePageFocus, usePageKeys } from "./pages-kit.ts"
import { BotAsks } from "./rail-row.tsx"
import { openMenu } from "./rail-view.tsx"
import { useRemembered } from "./remembered.ts"
import { botManagementItems } from "./row-actions.tsx"
import { useStore } from "./store.ts"
import { archiveFlow } from "./task-flows.tsx"
import { tc } from "./tui-copy.ts"
import { dialog, page } from "./ui.ts"
import { BOT_AVATAR, BOT_AVATAR_HERO, BOT_ROW_TEXT } from "./ui/bot.ts"
import { Button } from "./ui/button.tsx"
import { EASE_COLORS } from "./ui/motion.tsx"
import { PAGE_SCROLL, PAGE_TITLE, PG_ACTIONS, PG_TOP } from "./ui/page.ts"
import { Pending, SectionPending, staleClass } from "./ui/stale.tsx"
import { Tabs } from "./ui/tabs.tsx"
import { ToolbarSearch } from "./ui/toolbar-search.tsx"
import { TOOLBAR_HEIGHT } from "./ui/toolbar.ts"

function DirectoryRow({ children, open, action }: { children: ReactNode; open?: () => void; action?: ReactNode }) {
  const row = "flex min-w-0 flex-1 items-center gap-3 py-3 text-left"
  return (
    <li className="flex items-center gap-2 border-b-hairline border-line last:border-0">
      {open ? (
        <Button
          variant="row"
          className={`${row} ${EASE_COLORS} rounded-sm hover:bg-hover active:scale-99 motion-reduce:active:scale-none`}
          onClick={open}
        >
          {children}
        </Button>
      ) : (
        <div className={row}>{children}</div>
      )}
      {action}
    </li>
  )
}

function BotRow({ model, task, asks }: { model: AppModel; task: TaskRow; asks: number }) {
  const action = botAction(task.rowStatus?.kind, asks)
  const error = workerErrorBadge(task)
  const state = botStatusLabel(task, action, asks)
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
            <BotAsks
              label={state}
              className={`max-w-full text-meta ${error?.tone ?? (action === "waiting" ? "text-warning" : action === "working" ? "text-primary" : "text-muted-foreground")}`}
              onOpen={asks ? () => dialog.set(<InboxDialog model={model} botId={task.id} />) : undefined}
            />
          )}
        </span>
        <span className="truncate font-mono text-meta text-subtle" title={info}>
          {info}
        </span>
      </span>
    </>
  )
  return (
    <DirectoryRow
      open={
        task.archived
          ? undefined
          : () => {
              page.set(null)
              model.select(task.id)
            }
      }
      action={
        task.archived ? (
          <Button size="sm" title={tc("tasks", "menu.showBot")} onClick={() => void archiveFlow(model, task)}>
            {t("bots.restore")}
          </Button>
        ) : (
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
        )
      }
    >
      {identity}
    </DirectoryRow>
  )
}

function GroupRows({ model, term, open }: { model: AppModel; term: string; open: (id: string) => void }) {
  const tasks = useStore(model.tasks)?.tasks ?? []
  const read = useRemembered<{ groups: BotGroup[] }>(model, "bots.groups", undefined)
  if (!read.value) return <SectionPending {...read} onRetry={read.reload} rows={2} row="h-18" />
  const groups = read.value.groups.filter((group) =>
    [group.name, ...group.members.map((m) => m.name)].some((name) => name.toLowerCase().includes(term)),
  )
  return (
    <ul className={`m-0 list-none p-0 ${staleClass(read.stale)}`}>
      {!groups.length && (
        <li className="my-10 text-center text-muted-foreground">
          {t(term ? "bots.noGroupMatch" : tasks.filter(canGroup).length >= 2 ? "bots.noGroups" : "bots.needBots")}
        </li>
      )}
      {groups.map((group) => (
        <DirectoryRow key={group.id} open={() => open(group.id)}>
          <span className="flex w-12 shrink-0 -space-x-4">
            {group.members.slice(0, 2).map((m) => (
              <BotAvatar
                key={m.taskId}
                task={tasks.find((task) => task.id === m.taskId) ?? { repo: m.id }}
                className={`${BOT_AVATAR} size-8 first:mb-4 last:mt-4`}
              />
            ))}
          </span>
          <span className={`${BOT_ROW_TEXT} gap-1`}>
            <strong className="truncate text-title">{group.name}</strong>
            <span className="truncate text-meta text-muted-foreground">
              {group.members.map((m) => m.name).join(" · ")}
            </span>
          </span>
        </DirectoryRow>
      ))}
    </ul>
  )
}

export function BotsView({ model }: { model: AppModel }) {
  const payload = useStore(model.tasks)
  const root = usePageFocus()
  const [tab, setTab] = useState<"visible" | "hidden" | "groups">("visible")
  const [group, setGroup] = useState<string | null>(null)
  const [query, setQuery] = useState("")
  const { visible, hidden, empty, term, rows } = botDirectory(payload, tab === "hidden" ? tab : "visible", query)
  const openGroup = (id: string) => {
    setTab("groups")
    setGroup(id)
  }
  usePageKeys((e) => {
    if (e.key !== "Escape" && e.key !== "q" && !(e.ctrlKey && e.key === "c")) return false
    if (group) setGroup(null)
    else page.set(null)
    return true
  })
  if (group) return <GroupChat key={group} model={model} id={group} back={() => setGroup(null)} />
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: the page takes focus for page navigation
    <div className={`group/pane ${PAGE_SCROLL}`} tabIndex={0} ref={root}>
      <div className="mx-auto max-w-3xl">
        <div className={`${PG_TOP} items-center`}>
          <h1 className={PAGE_TITLE}>{t("bots.manager")}</h1>
          <div className={PG_ACTIONS}>
            {payload && payload.tasks.filter(canGroup).length >= 2 && (
              <Button
                onClick={() =>
                  dialog.set(
                    <GroupDialog
                      model={model}
                      saved={(next) => {
                        setQuery("")
                        openGroup(next.id)
                      }}
                    />,
                  )
                }
              >
                {t("bots.newGroup")}
              </Button>
            )}
            <Button tone="primary" className="gap-1.5" onClick={() => openNewBot(model)}>
              <IconPlus className="size-3.5" aria-hidden="true" />
              {t("bots.fresh")}
            </Button>
          </div>
        </div>
        {!payload ? (
          <Pending rows={3} row="h-18" className="mt-4" />
        ) : (
          <>
            {empty && tab !== "groups" && (
              <div className="mt-16 flex flex-col items-center gap-2 text-center">
                <BotAvatar task={{ repo: "rove" }} className={BOT_AVATAR_HERO} followEyes />
                <strong>{t("bots.first")}</strong>
                <span className="max-w-72 text-muted-foreground">{t("bots.intro")}</span>
              </div>
            )}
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
                  { id: "groups", label: t("bots.groups") },
                ]}
                value={tab}
                onChange={setTab}
              />
              <ToolbarSearch
                className="w-60 narrow:w-full"
                label={t(tab === "groups" ? "bots.searchGroups" : "bots.search")}
                value={query}
                onChange={setQuery}
              />
            </div>
            {tab === "groups" ? (
              <GroupRows model={model} term={term} open={openGroup} />
            ) : empty ? null : rows.length ? (
              <ul key={tab} className={`m-0 list-none p-0 ${staleClass(!model.hasLiveTasks())}`}>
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
              <output className="block my-10 text-center text-muted-foreground">
                {t(term ? "bots.noMatch" : tab === "hidden" ? "bots.noHidden" : "bots.noVisible")}
              </output>
            )}
          </>
        )}
      </div>
    </div>
  )
}
