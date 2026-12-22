import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { CardHead } from "@sma1lboy/rove-ui/card-head.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { EASE_COLORS, TOOLBAR_HEIGHT } from "@sma1lboy/rove-ui/recipes.ts"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { Tabs } from "@sma1lboy/rove-ui/tabs.tsx"
import { type ReactNode, useEffect, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { BotAvatar } from "../bot-avatar.tsx"
import { t } from "../i18n/index.ts"
import { BotAsks } from "../inbox/bot-asks.tsx"
import type { AppModel } from "../model.ts"
import { usePageFocus, usePageKeys } from "../mods/pages-kit.ts"
import { botManagementItems } from "../rail/row-actions.tsx"
import { archiveFlow } from "../sessions/task-flows.tsx"
import { useNarrow } from "../shell/layout.ts"
import { openInbox } from "../shell/open-actions.ts"
import { tc } from "../shell/tui-copy.ts"
import { useStore } from "../store.ts"
import { botGroupFocus, botGroupFrom, openMenu, page } from "../ui.ts"
import { BOT_AVATAR, BOT_AVATAR_ROW, BOT_ROW_TEXT } from "../ui/chat/bot.ts"
import { Pending, SectionPending } from "../ui/controls/stale.tsx"
import { ToolbarSearch } from "../ui/controls/toolbar-search.tsx"
import { bentoCardClass } from "../ui/pages/settings.ts"
import { PAGE_SCROLL, PAGE_TITLE, PG_ACTIONS, PG_PENDING, PG_SUB, PG_TOOLBAR, PG_TOP } from "../ui/shell/page.ts"
import { botDetails, botDirectory } from "./bot-directory.ts"
import { GroupChat } from "./bot-group-chat.tsx"
import { groupMenu, newGroup } from "./bot-group-dialog.tsx"
import { GroupFace, GroupSub } from "./bot-group-rows.tsx"
import { canGroup, useGroups } from "./bot-groups.ts"
import { RoleBrowser, RoleFace } from "./bot-role-browser.tsx"
import { ROLES, roleName, roleToTry } from "./bot-start.ts"
import { workerErrorBadge } from "./bot-working.tsx"
import { openNewBot } from "./bots-dialog.tsx"
import { botMood, botNeedsCount, botStateLabel, isBot, warmBotParts } from "./bots.ts"
import { loadBotFace } from "./face/face-cache.ts"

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
  const action = botMood(task, asks)
  const error = workerErrorBadge(task)
  const state = botStateLabel(task, asks)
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
          {!task.archived && state && (
            <BotAsks
              label={state}
              className={`max-w-full text-meta ${error?.tone ?? (action === "waiting" ? "text-warning" : action === "working" ? "text-primary" : "text-muted-foreground")}`}
              onOpen={asks ? () => openInbox(model, task.id) : undefined}
            />
          )}
        </span>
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
  return (
    <ul className={`m-0 list-none p-0 ${staleClass(read.stale)}`}>
      {!groups.length && (
        <li className="my-10 flex flex-col items-center gap-3 text-center text-muted-foreground">
          {t(term ? "bots.noGroupMatch" : tasks.filter(canGroup).length >= 2 ? "bots.noGroups" : "bots.needAnother")}
          {!term && <Button onClick={() => newGroup(model)}>{t("bots.newGroup")}</Button>}
        </li>
      )}
      {groups.map((group) => (
        <DirectoryRow
          key={group.id}
          open={() => open(group.id)}
          action={
            <Button
              variant="icon"
              className="shrink-0 touch:size-10"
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
        mark={<RoleFace look={ROLES[role]} name={name} className={`${BOT_AVATAR_ROW} mr-px w-narrow:mr-1`} />}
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
  useEffect(warmBotParts, [])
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
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: the page takes focus for page navigation
    <div className={`group/pane ${PAGE_SCROLL}`} tabIndex={0} ref={root}>
      <div className="mx-auto w-full max-w-5xl">
        <div className={`${PG_TOP} items-center ${roles ? "narrow:items-start" : ""}`}>
          <h1 className={PAGE_TITLE}>{t("bots.manager")}</h1>
          <div className={PG_ACTIONS}>
            {roles ? (
              <>
                {!empty && <Button onClick={() => setBrowsing(false)}>{t("bots.mine")}</Button>}
                <Button onClick={() => openNewBot(model, undefined, "own")}>{t("bots.custom")}</Button>
              </>
            ) : narrow ? (
              <Button
                variant="icon"
                className="-my-1 shrink-0 touch:size-10"
                aria-label={t("bots.newMenu")}
                title={t("bots.newMenu")}
                aria-haspopup="menu"
                data-bots-new
                onClick={(e) =>
                  openMenu(e, [
                    ...(payload ? [{ label: t("bots.newGroup"), run: startGroup }] : []),
                    { label: t("bots.fresh"), run: () => setBrowsing(true) },
                  ])
                }
              >
                <Icon name="add" size="lg" />
              </Button>
            ) : (
              <>
                {payload && <Button onClick={startGroup}>{t("bots.newGroup")}</Button>}
                <Button tone="primary" className="gap-1.5" onClick={() => setBrowsing(true)}>
                  <Icon name="add" />
                  {t("bots.fresh")}
                </Button>
              </>
            )}
          </div>
        </div>
        {!payload ? (
          <Pending rows={3} row="h-18" className={PG_PENDING} />
        ) : roles ? (
          <>
            <p className={`${PG_SUB} narrow:mb-3`}>{t("bots.about")}</p>
            <RoleBrowser model={model} first={roleToTry(names)} />
          </>
        ) : (
          <>
            <div data-align-controls className={PG_TOOLBAR}>
              <Tabs
                className={TOOLBAR_HEIGHT}
                boxed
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
              <div className="my-10 flex animate-blur-in flex-col items-center gap-3 text-center text-muted-foreground motion-reduce:animate-none">
                <output>{t(term ? "bots.noMatch" : tab === "hidden" ? "bots.noHidden" : "bots.noVisible")}</output>
                {term ? (
                  <Button onClick={() => setQuery("")}>{t("bots.clearSearch")}</Button>
                ) : (
                  tab === "visible" && <Button onClick={() => setTab("hidden")}>{t("bots.showHidden")}</Button>
                )}
              </div>
            )}
            {tab === "visible" && !term && <TryRole names={names} open={() => setBrowsing(true)} />}
          </>
        )}
      </div>
    </div>
  )
}
