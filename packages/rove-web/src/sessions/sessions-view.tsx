import { relativeAge } from "@sma1lboy/rove-core/lib/pure/display/relative-time.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Checkbox } from "@sma1lboy/rove-ui/check-row.tsx"
import { Dots } from "@sma1lboy/rove-ui/dots.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { useEffect, useMemo, useRef, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { botLine, chatsAsBot, isBot } from "../bots/bots.ts"
import { t } from "../i18n/index.ts"
import { type Hit, MIN_CHARS } from "../lib/search-hits.ts"
import type { AppModel } from "../model.ts"
import { projectLabel, repoKey, usePageKeys } from "../mods/pages-kit.ts"
import { sessionRowMenu } from "../rail/rail-row-handlers.ts"
import { BotUnread } from "../rail/rail-row.tsx"
import { isNoProject } from "../rail/rail.ts"
import { taskMenu } from "../rail/row-actions.tsx"
import { prSettled } from "../review/pr-strip.ts"
import { useNarrow } from "../shell/layout.ts"
import { HitEntry, SaidNotes, SectionHead, hitPlace, useConversationHits } from "../shell/palette-search.tsx"
import { tc } from "../shell/tui-copy.ts"
import { useStore } from "../store.ts"
import { SessionRecap } from "../transcript/session-recap-view.tsx"
import { openTranscriptAt } from "../transcript/transcript-focus.ts"
import { openMenu, page, sessionsRepo, sessionsSearch, sessionsTab, tuckRare } from "../ui.ts"
import { Pending } from "../ui/controls/stale.tsx"
import { ToolbarSearch } from "../ui/controls/toolbar-search.tsx"
import { PHONE_FLOAT_SEARCH } from "../ui/phone/phone.tsx"
import { Page, PageEmpty, PageTabs } from "../ui/shell/page-frame.tsx"
import {
  PG_CARD_ROW,
  PG_LIST,
  PG_ROW_LINE,
  PG_ROW_MARK,
  PG_ROW_SUB,
  PG_ROW_WHEN,
  PG_TOOLBAR,
  pgRowClass,
  pgRowNameClass,
} from "../ui/shell/page.ts"
import { StatusGlyph } from "../ui/status/status-orb.tsx"
import { ArchiveFlags } from "./archive/archive-button.tsx"
import { archiveFlow, archiveLabel, archiveMany } from "./archive/archive-flow.tsx"
import { archivePlan, togglePick } from "./archive/archive-plan.ts"
import {
  type SessionsTab,
  archivedUnread,
  matchesSession,
  saidIn,
  sessionRepos,
  sessionRows,
  sessionsFound,
} from "./sessions-data.ts"

export function SessionsView({ model }: { model: AppModel }) {
  const scope = useStore(sessionsRepo) ?? ""
  return <WorkspaceSessions key={scope} scope={scope} model={model} />
}

function WorkspaceSessions({ scope, model }: { scope: string; model: AppModel }) {
  const phone = useNarrow()
  const own = useStore(model.tasks)
  const remote = useStore(model.remote)
  const every = useMemo(() => [...(own?.tasks ?? []), ...remote], [own, remote])
  const payload = useMemo(() => own && { ...own, tasks: every }, [own, every])
  const [query, setQuery] = useState("")
  const tab = useStore(sessionsTab)
  const [cursor, setCursor] = useState(0)
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null)
  const [first, setFirst] = useState<ReadonlySet<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const repos = useMemo(() => sessionRepos(payload), [payload])
  const repo = scope === "" ? null : scope
  const said = useConversationHits(model, picked ? "" : query, repo)
  const active = useMemo(() => sessionRows(payload, repo, "active"), [payload, repo])
  const archived = useMemo(() => sessionRows(payload, repo, "archived"), [payload, repo])
  const unlisted = archivedUnread(payload)
  const repoLabels = useMemo(() => {
    const map = new Map<string, string>()
    for (const r of repos) map.set(r, projectLabel(r, repos))
    return map
  }, [repos])
  const needle = query.trim().toLowerCase()
  const found = useMemo(
    () => ({
      active: active.filter((task) => matchesSession(task, needle)),
      archived: archived.filter((task) => matchesSession(task, needle)),
    }),
    [active, archived, needle],
  )
  const settled = useMemo(
    () => new Set(active.filter((task) => prSettled(task, every)).map((task) => task.id)),
    [active, every],
  )
  const picking = picked !== null
  const searching = !picking && needle !== ""
  const rows = useMemo(() => {
    if (searching) return sessionsFound(active, archived, needle)
    return picking ? [...found[tab]].sort((a, b) => Number(first.has(b.id)) - Number(first.has(a.id))) : found[tab]
  }, [found, tab, picking, first, searching, active, archived, needle])
  const byId = useMemo(() => new Map([...active, ...archived].map((task) => [task.id, task])), [active, archived])
  const { hits, unread } = useMemo(
    () => (said.kind === "done" ? saidIn([...byId.values()], said.reply) : { hits: [], unread: 0 }),
    [said, byId],
  )
  const cut = said.kind === "done" && said.reply.truncated
  const waiting = searching && needle.length >= MIN_CHARS && said.kind !== "done" && said.kind !== "failed"
  const workspaceOf = (task: TaskRow) =>
    repo !== null || isNoProject(task)
      ? undefined
      : chatsAsBot(task)
        ? t("bots.group")
        : (repoLabels.get(task.repo) ?? projectLabel(task.repo, repos))
  const idle = archivePlan(model, settled).chosen
  const plan = picked && archivePlan(model, picked)
  const chosen = useMemo(
    () => (plan ? active.filter((task) => picked?.has(task.id) && !plan.blocked.has(task.id)) : []),
    [plan, active, picked],
  )
  const hidden = useMemo(
    () => (needle ? chosen.filter((task) => !matchesSession(task, needle)).length : 0),
    [needle, chosen],
  )
  const toggle = (id: string) => {
    if (!picked || busy || plan?.blocked.has(id)) return
    setPicked(togglePick(every, picked, id))
  }
  const pick = (tasks: readonly TaskRow[]) => {
    const ids = new Set(tasks.map((task) => task.id))
    sessionsTab.set("active")
    setFirst(ids)
    setPicked(ids)
    setCursor(0)
  }
  const submit = () => {
    setBusy(true)
    void archiveMany(model, chosen, () => setPicked(null)).finally(() => setBusy(false))
  }
  const at = Math.min(cursor, Math.max(0, rows.length - 1))

  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!sessionsSearch.get()) return root.current?.focus()
    sessionsSearch.set(false)
    root.current?.querySelector<HTMLInputElement>("input[type=search]")?.focus()
  }, [])
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    list.current?.querySelector(`[data-row="${at}"]`)?.scrollIntoView({ block: "nearest" })
  }, [at])

  const open = (taskId: string, tabId: string | null = null) => {
    page.set(null)
    model.select(taskId, tabId)
  }
  const openHit = (hit: Hit) => {
    open(hit.taskId, hit.tabId ?? null)
    openTranscriptAt(hit.taskId, hit)
  }
  const flip = (next: SessionsTab) => {
    if (busy) return
    setPicked(null)
    sessionsTab.set(next)
    setCursor(0)
  }
  const cycle = (back: boolean) => {
    const scopes = ["", ...repos]
    const here = scopes.findIndex((s) => (s === "" ? scope === "" : repoKey(s) === repoKey(scope)))
    sessionsRepo.set(scopes[(Math.max(0, here) + (back ? scopes.length - 1 : 1)) % scopes.length] ?? "")
    sessionsTab.set("active")
    setCursor(0)
  }

  usePageKeys((e) => {
    if (picked && e.key === "Tab") return false
    if (e.key === "Enter" && e.target instanceof HTMLButtonElement) return false
    if (e.ctrlKey) {
      if (e.key !== "c") return false
      page.set(null)
      return true
    }
    const row = rows[at]
    switch (e.key) {
      case "Escape":
      case "q":
        if (picked) {
          if (!busy) setPicked(null)
          return true
        }
        page.set(null)
        return true
      case "j":
      case "ArrowDown":
        setCursor(Math.max(0, Math.min(rows.length - 1, at + 1)))
        return true
      case "k":
      case "ArrowUp":
        setCursor(Math.max(0, at - 1))
        return true
      case "Tab":
        cycle(e.shiftKey)
        return true
      case "a":
        if (!searching) flip(tab === "active" ? "archived" : "active")
        return true
      case "Enter":
        if (row) {
          if (picked) toggle(row.id)
          else open(row.id)
        }
        return true
      default:
        return false
    }
  })

  const now = Date.now()
  const search = (
    <ToolbarSearch
      className={`min-w-0 w-60 ${picked ? "narrow:flex-1" : "narrow:w-full"}`}
      size={phone && !picked ? "form" : "toolbar"}
      label={t("menu.archiveSearch")}
      placeholder={t("menu.searchSessions")}
      value={query}
      onChange={(next) => {
        setQuery(next)
        setCursor(0)
      }}
    />
  )
  return (
    <Page
      title={t("sessions.title")}
      note={repo ? projectLabel(repo, repos) : t("sessions.allProjects")}
      rootRef={root}
      fill={!!picked}
      action={
        chosen.length > 0
          ? {
              label: archiveLabel(chosen.length),
              tone: "accent",
              disabled: busy,
              onClick: submit,
            }
          : undefined
      }
    >
      <div data-align-controls className={PG_TOOLBAR}>
        <div className={searching ? "invisible narrow:hidden" : "contents"}>
          <PageTabs
            tabs={[
              { id: "active", label: `${t("sessions.active")} ${found.active.length}` },
              {
                id: "archived",
                label: unlisted ? t("sessions.archived") : `${t("sessions.archived")} ${found.archived.length}`,
              },
            ]}
            value={tab}
            onChange={flip}
          />
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2 narrow:w-full">
          {(!phone || picked) && search}
          {!picked && (searching || tab === "active") && idle.length > 0 && (
            <Button size="lg" className="gap-1" onClick={() => pick(idle)}>
              <Icon name="archive" />
              {t("menu.pickMerged", { count: idle.length })}
            </Button>
          )}
          {picked ? (
            <Button size="lg" disabled={busy} onClick={() => setPicked(null)}>
              {t("dialog.cancel")}
            </Button>
          ) : (
            (searching || tab === "active") &&
            active.length > 0 && (
              <Button size="lg" className="gap-1" onClick={() => pick([])}>
                <Icon name="select" />
                {t("menu.selectSessions")}
              </Button>
            )
          )}
        </div>
      </div>
      {picked && (
        <div className="mb-2 flex min-h-10 flex-wrap items-center gap-2 text-meta text-muted-foreground">
          <span className="flex-1">{t("menu.archiveNote")}</span>
          {hidden > 0 && <span className="text-warning">{t("menu.archiveHidden", { count: hidden })}</span>}
          {chosen.length > 0 && (
            <Button tone="primary" className="ml-auto narrow:hidden" disabled={busy} onClick={submit}>
              {archiveLabel(chosen.length)}
              {busy && <Dots />}
            </Button>
          )}
        </div>
      )}
      {!picked && payload && tab === "active" && model.hasLiveTasks() ? (
        <div className={searching ? "hidden" : "contents"}>
          <SessionRecap key={repoKey(scope)} scope={repoKey(scope)} rows={active} payload={payload} open={open} />
        </div>
      ) : null}
      {!payload || (unlisted && rows.length === 0 && (searching || tab === "archived")) ? (
        <Pending rows={6} row="h-11" />
      ) : rows.length === 0 && (hits.length > 0 || waiting) ? null : rows.length === 0 ? (
        <PageEmpty>
          {t(needle ? "menu.archiveNone" : tab === "archived" ? "sessions.emptyArchived" : "sessions.emptyActive")}
        </PageEmpty>
      ) : (
        <div
          key={searching ? "found" : tab}
          className={`${picked ? `${PG_LIST} wide:overflow-y-auto` : PG_LIST} ${staleClass(false)}`}
          ref={list}
        >
          {rows.map((task, index) => {
            if (picked && plan) {
              const why = plan.blocked.get(task.id)
              const checked = picked.has(task.id) && !why
              return (
                // biome-ignore lint/a11y/noLabelWithoutControl: Checkbox is the control
                <label
                  key={task.id}
                  data-row={index}
                  className={`flex shrink-0 items-center gap-2 rounded-item px-2 py-2 ${PG_CARD_ROW} narrow:min-h-16 narrow:gap-3 narrow:px-4 narrow:not-first:before:left-12 ${checked ? "bg-menu" : "hover:bg-hover"} ${why ? "cursor-default" : "cursor-pointer"}`}
                >
                  <Checkbox
                    aria-label={task.label}
                    checked={checked}
                    disabled={busy || !!why}
                    onKeyDown={(e) => {
                      if (e.key === "Escape" && !busy) {
                        e.preventDefault()
                        setPicked(null)
                        root.current?.focus()
                      }
                    }}
                    onChange={() => toggle(task.id)}
                  />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate" title={task.label}>
                      {task.label}
                    </span>
                    <span className="truncate font-mono text-meta text-muted-foreground">{task.branch}</span>
                    <ArchiveFlags task={task} why={why} settled={settled.has(task.id)} />
                  </span>
                </label>
              )
            }
            const changed = Date.parse(task.updatedAt ?? task.createdAt ?? "")
            return (
              // biome-ignore lint/a11y/useKeyWithClickEvents: the page's keys (j/k, Enter) drive the list
              <div
                key={task.id}
                data-row={index}
                className={pgRowClass(index === at && !phone)}
                onClick={() => open(task.id)}
                onContextMenu={(e) => {
                  setCursor(index)
                  openMenu(
                    e,
                    phone && !isBot(task)
                      ? sessionRowMenu(model, task, undefined, () => {}, true)
                      : tuckRare(taskMenu(model, task, null), t("menu.more")),
                  )
                }}
              >
                <span className={PG_ROW_LINE} title={task.label}>
                  <span className={pgRowNameClass(false)}>{task.label}</span>
                  <span className={PG_ROW_WHEN}>
                    {Number.isFinite(changed) ? relativeAge(changed, now) : ""}
                    {!task.archived &&
                      (isBot(task) ? botLine(task).unread && <BotUnread /> : <StatusGlyph status={task.rowStatus} />)}
                    {task.archived && (
                      <span className={PG_ROW_MARK}>
                        <Button
                          variant="icon"
                          hit="tight"
                          title={tc("tasks", "menu.unarchive")}
                          aria-label={tc("tasks", "menu.unarchive")}
                          disabled={task.deleting || task.machine?.stale}
                          onClick={(e) => {
                            e.stopPropagation()
                            void archiveFlow(model, task)
                          }}
                        >
                          <Icon name="archive-off" narrow="lg" />
                        </Button>
                      </span>
                    )}
                  </span>
                </span>
                <span className={PG_ROW_SUB}>
                  {searching && task.archived && <span className="flex-none">{t("sessions.archived")}</span>}
                  {task.machine && <span className="flex-none">{task.machine.label}</span>}
                  {workspaceOf(task) && <span className="flex-none">{workspaceOf(task)}</span>}
                  {task.branch && <span className="truncate font-mono">{task.branch}</span>}
                </span>
              </div>
            )
          })}
        </div>
      )}
      {said.kind !== "idle" &&
        (said.kind !== "done" ||
          said.waiting ||
          hits.length > 0 ||
          cut ||
          unread > 0 ||
          said.reply.notSearched?.length) && (
          <section className={`flex flex-col gap-1 ${rows.length > 0 ? "wide:mt-5" : ""}`}>
            <SectionHead>{t("search.inConversations")}</SectionHead>
            {hits.map((hit) => {
              const task = byId.get(hit.taskId)
              return (
                <HitEntry
                  key={`${hit.taskId}:${hit.tabId ?? ""}:${hit.at}`}
                  hit={hit}
                  place={hitPlace(hit, task, task && workspaceOf(task))}
                  query={said.kind === "done" ? said.query : ""}
                  selected={false}
                  onHover={() => {}}
                  onOpen={() => openHit(hit)}
                />
              )
            })}
            <SaidNotes said={said} none={hits.length === 0} unread={unread} />
          </section>
        )}
      {phone && !picked && <div className={PHONE_FLOAT_SEARCH}>{search}</div>}
    </Page>
  )
}
