import { relativeAge } from "@sma1lboy/rove-core/lib/pure/display/relative-time.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { TOOLBAR_HEIGHT } from "@sma1lboy/rove-ui/recipes.ts"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { Tabs } from "@sma1lboy/rove-ui/tabs.tsx"
import { useEffect, useMemo, useRef, useState } from "react"
import { botLine, isBot } from "../bots/bots.ts"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { projectLabel, repoKey, usePageKeys } from "../mods/pages-kit.ts"
import { archivePlan } from "../rail/archive-batch.ts"
import { ArchiveFlags, archiveLabel, useArchiveSubmit } from "../rail/rail-archive.tsx"
import { BotUnread } from "../rail/rail-row.tsx"
import { isNoProject } from "../rail/rail.ts"
import { taskMenu } from "../rail/row-actions.tsx"
import { tc } from "../shell/tui-copy.ts"
import { useStore } from "../store.ts"
import { SessionRecap } from "../transcript/session-recap-view.tsx"
import { openMenu, page, sessionsRepo, tuckRare } from "../ui.ts"
import { Pending } from "../ui/controls/stale.tsx"
import { ToolbarSearch } from "../ui/controls/toolbar-search.tsx"
import {
  PAGE,
  PAGE_SCROLL,
  PAGE_TITLE,
  PG_LIST,
  PG_PENDING,
  PG_ROW_LINE,
  PG_ROW_SUB,
  PG_ROW_WHEN,
  PG_TOOLBAR,
  PG_TOP,
  pgHintClass,
  pgRowClass,
  pgRowNameClass,
} from "../ui/shell/page.ts"
import { StatusGlyph } from "../ui/status/status-orb.tsx"
import { type SessionsTab, matchesSession, sessionRepos, sessionRows } from "./sessions-data.ts"
import { archiveFlow } from "./task-flows.tsx"

export function SessionsView({ model }: { model: AppModel }) {
  const scope = useStore(sessionsRepo) ?? ""
  return <WorkspaceSessions key={scope} scope={scope} model={model} />
}

function WorkspaceSessions({ scope, model }: { scope: string; model: AppModel }) {
  const payload = useStore(model.tasks)
  const [query, setQuery] = useState("")
  const [tab, setTab] = useState<SessionsTab>("active")
  const [cursor, setCursor] = useState(0)
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null)
  const { busy, errors, setErrors, submit } = useArchiveSubmit(model, () => setPicked(null))
  useStore(model.tabs)
  useStore(model.remote)
  const repos = useMemo(() => sessionRepos(payload), [payload])
  const repo = scope === "" ? null : scope
  const active = useMemo(() => sessionRows(payload, repo, "active"), [payload, repo])
  const archived = useMemo(() => sessionRows(payload, repo, "archived"), [payload, repo])
  const repoLabels = useMemo(() => {
    const map = new Map<string, string>()
    for (const r of repos) map.set(r, projectLabel(r, repos))
    return map
  }, [repos])
  const needle = query.trim().toLowerCase()
  const rows = useMemo(() => {
    const base = (tab === "active" ? active : archived).filter((task) => matchesSession(task, needle))
    if (picked) base.sort((a, b) => Number(b.pr?.lifecycle === "merged") - Number(a.pr?.lifecycle === "merged"))
    return base
  }, [tab, active, archived, needle, picked])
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
    const next = new Set(picked)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setPicked(next)
  }
  const at = Math.min(cursor, Math.max(0, rows.length - 1))

  const root = useRef<HTMLDivElement>(null)
  useEffect(() => root.current?.focus(), [])
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    list.current?.querySelector(`[data-row="${at}"]`)?.scrollIntoView({ block: "nearest" })
  }, [at])

  const open = (taskId: string, tabId: string | null = null) => {
    page.set(null)
    model.select(taskId, tabId)
  }
  const flip = (next: SessionsTab) => {
    if (busy) return
    setPicked(null)
    setTab(next)
    setQuery("")
    setCursor(0)
  }
  const cycle = (back: boolean) => {
    const scopes = ["", ...repos]
    const here = scopes.findIndex((s) => (s === "" ? scope === "" : repoKey(s) === repoKey(scope)))
    sessionsRepo.set(scopes[(Math.max(0, here) + (back ? scopes.length - 1 : 1)) % scopes.length] ?? "")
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
        flip(tab === "active" ? "archived" : "active")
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
  const layout = picked ? `${PAGE} flex flex-col overflow-y-auto` : PAGE_SCROLL
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: the page takes the TUI page keys while focused
    <div className={`group/pane ${layout}`} tabIndex={0} ref={root}>
      <div className={`${PG_TOP} narrow:flex-col narrow:gap-1`}>
        <h1 className={PAGE_TITLE}>{t("sessions.title")}</h1>
        <span className={`touch:empty:hidden! text-muted-foreground ${pgHintClass(false)}`}>
          {repo ? projectLabel(repo, repos) : t("sessions.allProjects")}
        </span>
      </div>
      <div data-align-controls className={PG_TOOLBAR}>
        <Tabs
          className={TOOLBAR_HEIGHT}
          boxed
          tabs={[
            { id: "active", label: `${t("sessions.active")} ${active.length}` },
            { id: "archived", label: `${t("sessions.archived")} ${archived.length}` },
          ]}
          value={tab}
          onChange={flip}
        />
        <div className="flex min-w-0 flex-wrap items-center gap-2 narrow:w-full">
          <ToolbarSearch
            className="min-w-0 w-60 narrow:flex-1"
            label={t("menu.archiveSearch")}
            placeholder={t("menu.searchSessions")}
            value={query}
            onChange={(next) => {
              setQuery(next)
              setCursor(0)
            }}
          />
          {picked ? (
            <Button size="lg" disabled={busy} onClick={() => setPicked(null)}>
              {t("dialog.cancel")}
            </Button>
          ) : (
            tab === "active" &&
            active.length > 0 && (
              <Button
                size="lg"
                className="gap-1.5"
                onClick={() => {
                  setPicked(new Set())
                  setErrors([])
                }}
              >
                <Icon name="select" />
                {t("menu.selectSessions")}
              </Button>
            )
          )}
        </div>
      </div>
      {picked && (
        <div className="mb-2 flex min-h-10 flex-wrap items-center gap-2 text-meta text-muted-foreground">
          <span className={chosen.length ? "flex-1 narrow:hidden" : "flex-1"}>{t("menu.archiveNote")}</span>
          {hidden > 0 && <span className="text-warning">{t("menu.archiveHidden", { count: hidden })}</span>}
          {chosen.length > 0 && (
            <Button tone="primary" className="ml-auto" disabled={busy} onClick={() => void submit(chosen)}>
              {archiveLabel(chosen.length)}
            </Button>
          )}
          {errors.map((message) => (
            <span key={message} role="alert" className="w-full text-error wrap-anywhere">
              {message}
            </span>
          ))}
        </div>
      )}
      {!picked && payload && tab === "active" && model.hasLiveTasks() ? (
        <SessionRecap key={repoKey(scope)} scope={repoKey(scope)} rows={active} payload={payload} open={open} />
      ) : null}
      {!payload ? (
        <Pending rows={6} row="h-11" className={PG_PENDING} />
      ) : rows.length === 0 ? (
        <p className="text-muted-foreground">
          {t(needle ? "menu.archiveNone" : tab === "archived" ? "sessions.emptyArchived" : "sessions.emptyActive")}
        </p>
      ) : (
        <div key={tab} className={`${picked ? `${PG_LIST} overflow-y-auto` : PG_LIST} ${staleClass(false)}`} ref={list}>
          {rows.map((task, index) => {
            if (picked && plan) {
              const why = plan.blocked.get(task.id)
              const checked = picked.has(task.id) && !why
              return (
                <label
                  key={task.id}
                  data-row={index}
                  className={`flex shrink-0 items-center gap-2 rounded-sm px-2.5 py-1.5 ${checked ? "bg-menu" : "hover:bg-hover"} ${why ? "cursor-default" : "cursor-pointer"}`}
                >
                  <input
                    type="checkbox"
                    aria-label={task.label}
                    checked={checked}
                    disabled={busy || !!why}
                    className="accent-primary"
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
                    <ArchiveFlags task={task} why={why} />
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
                className={pgRowClass(index === at)}
                onClick={() => open(task.id)}
                onContextMenu={(e) => {
                  setCursor(index)
                  openMenu(e, tuckRare(taskMenu(model, task, null), t("menu.more")))
                }}
              >
                <span className={PG_ROW_LINE} title={task.label}>
                  <span className={pgRowNameClass(false)}>{task.label}</span>
                  <span className={PG_ROW_WHEN}>
                    {Number.isFinite(changed) ? relativeAge(changed, now) : ""}
                    {tab === "active" &&
                      (isBot(task) ? botLine(task).unread && <BotUnread /> : <StatusGlyph status={task.rowStatus} />)}
                    {tab === "archived" && (
                      <Button
                        variant="icon"
                        title={tc("tasks", "menu.unarchive")}
                        aria-label={tc("tasks", "menu.unarchive")}
                        disabled={task.deleting || task.machine?.stale}
                        onClick={(e) => {
                          e.stopPropagation()
                          void archiveFlow(model, task)
                        }}
                      >
                        <Icon name="archive-off" />
                      </Button>
                    )}
                  </span>
                </span>
                <span className={PG_ROW_SUB}>
                  {repo === null && !isNoProject(task) && (
                    <span className="flex-none">
                      {isBot(task) ? t("bots.group") : (repoLabels.get(task.repo) ?? projectLabel(task.repo, repos))}
                    </span>
                  )}
                  {task.branch && <span className="truncate font-mono">{task.branch}</span>}
                </span>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
