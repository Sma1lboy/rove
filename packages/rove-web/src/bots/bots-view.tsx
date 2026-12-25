import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { CardHead } from "@sma1lboy/rove-ui/card-head.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { EASE_COLORS } from "@sma1lboy/rove-ui/recipes.ts"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { type ReactNode, useEffect, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { BotAvatar } from "../bot-avatar.tsx"
import { t } from "../i18n/index.ts"
import { BotAsks } from "../inbox/bot-asks.tsx"
import { ago } from "../lib/when.ts"
import type { AppModel } from "../model.ts"
import { usePageFocus, usePageKeys } from "../mods/pages-kit.ts"
import { botManagementItems } from "../rail/row-actions.tsx"
import { archiveFlow } from "../sessions/archive/archive-flow.tsx"
import { useNarrow } from "../shell/layout.ts"
import { openInbox } from "../shell/open-actions.ts"
import { tc } from "../shell/tui-copy.ts"
import { useStore } from "../store.ts"
import { botGroupFocus, botGroupFrom, openMenu, page } from "../ui.ts"
import { BOT_AVATAR, BOT_AVATAR_ROW, BOT_ROW_TEXT } from "../ui/chat/bot.ts"
import { Pending, SectionPending } from "../ui/controls/stale.tsx"
import { ToolbarSearch } from "../ui/controls/toolbar-search.tsx"
import { bentoCardClass } from "../ui/pages/settings.ts"
import { Page, PageEmpty, PageTabs } from "../ui/shell/page-frame.tsx"
import { PG_ACTIONS, PG_CARD, PG_CARD_ROW, PG_TOOLBAR } from "../ui/shell/page.ts"
import { botDetails, botDirectory } from "./bot-directory.ts"
import { GroupChat } from "./bot-group-chat.tsx"
import { groupMenu, newGroup } from "./bot-group-dialog.tsx"
import { GroupFace, GroupSub } from "./bot-group-rows.tsx"
import { canGroup, useGroups } from "./bot-groups.ts"
import { RoleBrowser, RoleFace } from "./bot-role-browser.tsx"
import { ROLES, roleName, roleToTry } from "./bot-start.ts"
import { workerErrorBadge } from "./bot-working.tsx"
import { openNewBot } from "./bots-dialog.tsx"
import { botNeedsCount, botPose, botStateLabel, isBot } from "./bots.ts"
import { loadBotFace } from "./face/face-cache.ts"

function DirectoryRow({ children, open, action }: { children: ReactNode; open?: () => void; action?: ReactNode }) {
  const row = "flex min-w-0 flex-1 items-center gap-3 py-3 text-left narrow:pl-4"
  return (
    <li
      className={`flex items-center gap-2 border-b-hairline border-line last:border-0 ${PG_CARD_ROW} narrow:gap-0 narrow:pr-2 narrow:before:left-19`}
    >
      {open ? (
        <Button
          variant="row"
          className={`${row} ${EASE_COLORS} rounded-item narrow:rounded-none hover:bg-hover active:scale-99 motion-reduce:active:scale-none`}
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
  const action = botPose(task, asks)
  const error = workerErrorBadge(task)
  const state = botStateLabel(task, asks)
  const manage = t("bots.actions", { name: task.label })
  useEffect(() => {
    if (task.archived) void loadBotFace(model, task.id)
  }, [model, task.archived, task.id])
  const active = task.botAbout?.activeAt
  const info = [active && t("bots.lastActive", { when: ago(active) }), botDetails(task)].filter(Boolean).join(" · ")
  const identity = (
    <>
      <BotAvatar task={task} action={action} className={`${BOT_AVATAR} size-12`} />
      <span className={`${BOT_ROW_TEXT} gap-1`}>
        <span className="isolate flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <strong className="relative z-1 truncate text-title">{task.label}</strong>
          {!task.archived && state && (
            <BotAsks
              label={state}
              className={`max-w-full text-meta ${error?.tone ?? (action === "waiting" ? "text-warning" : action === "working" ? "text-primary" : "text-muted-foreground")}`}
              onOpen={asks ? () => openInbox(model, task.id) : undefined}
            />
          )}
        </span>
        {task.botAbout?.text && <span className="line-clamp-2 text-body">{task.botAbout.text}</span>}
        <span className="truncate text-meta text-muted-foreground" title={info}>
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
          <Button
            variant="icon"
            className="shrink-0 touch:size-11"
            aria-label={tc("tasks", "menu.showBot")}
            title={tc("tasks", "menu.showBot")}
            onClick={() => void archiveFlow(model, task)}
          >
            <Icon name="archive-off" />
          </Button>
        ) : (
          <Button
            variant="icon"
            className="shrink-0 touch:size-11"
            aria-label={manage}
            title={manage}
            aria-haspopup="menu"
            onClick={(e) => openMenu(e, botManagementItems(model, task))}
          >
            <Icon name="more" />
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
  const byId = new Map(tasks.map((row) => [row.id, row]))
  const read = useGroups(model)
  if (!read.value) return <SectionPending {...read} onRetry={read.reload} rows={2} row="h-18" />
  const groups = read.value.groups.filter((group) =>
    [group.name, ...group.members.map((m) => m.name)].some((name) => name.toLowerCase().includes(term)),
  )
  if (!groups.length)
    return (
      <PageEmpty>
        {t(term ? "bots.noGroupMatch" : tasks.filter(canGroup).length >= 2 ? "bots.noGroups" : "bots.needAnother")}
      </PageEmpty>
    )
  return (
    <ul className={`m-0 list-none p-0 ${PG_CARD} ${staleClass(read.stale)}`}>
      {groups.map((group) => (
        <DirectoryRow
          key={group.id}
          open={() => open(group.id)}
          action={
            <Button
              variant="icon"
              className="shrink-0 touch:size-11"
              aria-label={t("bots.groupActions")}
              title={t("bots.groupActions")}
              aria-haspopup="menu"
              data-group-menu={group.id}
              onClick={(e) => openMenu(e, groupMenu(model, group))}
            >
              <Icon name="more" />
            </Button>
          }
        >
          <GroupFace group={group} task={(id) => byId.get(id)} large />
          <span className={`${BOT_ROW_TEXT} gap-1`}>
            <strong className="truncate text-title">{group.name}</strong>
            <GroupSub group={group} className="text-meta text-muted-foreground" />
          </span>
        </DirectoryRow>
      ))}
    </ul>
  )
}

function TryRole({ names, open }: { names: readonly string[]; open: () => void }) {
  const role = roleToTry(names)
  if (!role) return null
  const name = roleName(role)
  return (
    <div className={`${bentoCardClass()} mt-4 animate-blur-in motion-reduce:animate-none`} data-try-role={role}>
      <CardHead
        mark={<RoleFace look={ROLES[role]} name={name} className={`${BOT_AVATAR_ROW} w-narrow:mr-1`} />}
        name={t("bots.tryRole", { name })}
        note={t("bots.quoted", { text: t(`bots.ask_${role}`) })}
      >
        <Button onClick={open}>{t("bots.seeRoles")}</Button>
      </CardHead>
    </div>
  )
}

export function BotsView({ model }: { model: AppModel }) {
  const payload = useStore(model.tasks)
  const root = usePageFocus()
  const group = useStore(botGroupFocus)
  const setGroup = (id: string | null) => botGroupFocus.set(id)
  const [tab, setTab] = useState<"visible" | "hidden" | "groups">(() => (group ? "groups" : "visible"))
  const [query, setQuery] = useState("")
  const [browsing, setBrowsing] = useState(false)
  const narrow = useNarrow()
  const { visible, hidden, empty, term, rows } = botDirectory(payload, tab === "hidden" ? tab : "visible", query)
  const openGroup = (id: string) => {
    setTab("groups")
    botGroupFrom.set("list")
    setGroup(id)
  }
  const back = () => {
    setTab("groups")
    setGroup(null)
  }
  usePageKeys((e) => {
    if (e.key !== "Escape" && e.key !== "q" && !(e.ctrlKey && e.key === "c")) return false
    if (group) back()
    else if (browsing && !empty) setBrowsing(false)
    else page.set(null)
    return true
  })
  if (group) return <GroupChat key={group} model={model} id={group} back={back} />
  const roles = !!payload && (empty || browsing)
  const startGroup = () => {
    setQuery("")
    newGroup(model)
  }
  const names = [...(payload?.tasks ?? []), ...(payload?.archived ?? [])].filter(isBot).map((task) => task.label)
  const fresh = { label: t("bots.fresh"), onClick: () => setBrowsing(true) }
  const addGroup = { label: t("bots.newGroup"), onClick: startGroup }
  return (
    <Page
      title={t("bots.manager")}
      note={roles ? t("bots.about") : undefined}
      rootRef={root}
      tools={
        roles ? (
          <div className={PG_ACTIONS}>
            {!empty && (
              <Button variant="link" onClick={() => setBrowsing(false)}>
                {t("bots.mine")}
              </Button>
            )}
            <Button size="lg" onClick={() => openNewBot(model, undefined, "own")}>
              {t("bots.custom")}
            </Button>
          </div>
        ) : (
          payload &&
          !narrow && (
            <Button size="lg" onClick={startGroup}>
              {t("bots.newGroup")}
            </Button>
          )
        )
      }
      primary={roles ? undefined : narrow && payload && tab === "groups" ? addGroup : fresh}
    >
      {!payload ? (
        <Pending rows={3} row="h-18" />
      ) : roles ? (
        <RoleBrowser model={model} first={roleToTry(names)} />
      ) : (
        <>
          <div data-align-controls className={PG_TOOLBAR}>
            <PageTabs
              tabs={[
                { id: "visible", label: `${t("bots.visible")} ${visible}` },
                ...(narrow && !hidden && tab !== "hidden"
                  ? []
                  : [{ id: "hidden" as const, label: `${t("bots.hidden")} ${hidden}` }]),
                { id: "groups", label: t("bots.groups") },
              ]}
              value={tab}
              onChange={setTab}
            />
            <ToolbarSearch
              className="w-60 narrow:w-auto narrow:min-w-36 narrow:flex-1"
              label={t(tab === "groups" ? "bots.searchGroups" : "bots.search")}
              value={query}
              onChange={setQuery}
            />
          </div>
          {tab === "groups" ? (
            <GroupRows model={model} term={term} open={openGroup} />
          ) : rows.length ? (
            <ul key={tab} className={`m-0 list-none p-0 ${PG_CARD} ${staleClass(!model.hasLiveTasks())}`}>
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
            <PageEmpty
              action={
                term
                  ? { label: t("bots.clearSearch"), onClick: () => setQuery("") }
                  : tab === "visible"
                    ? { label: t("bots.showHidden"), onClick: () => setTab("hidden") }
                    : undefined
              }
            >
              {t(term ? "bots.noMatch" : tab === "hidden" ? "bots.noHidden" : "bots.noVisible")}
            </PageEmpty>
          )}
          {tab === "visible" && !term && <TryRole names={names} open={() => setBrowsing(true)} />}
        </>
      )}
    </Page>
  )
}
