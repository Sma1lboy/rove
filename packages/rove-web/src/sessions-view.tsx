import { relativeAge } from "@sma1lboy/rove-core/lib/relative-time.ts"
import { IconArchiveOff, IconSearch, IconSelect } from "@tabler/icons-react"
import { useEffect, useRef, useState } from "react"
import { archivePlan } from "./archive-batch.ts"
import { isBot } from "./bots.ts"
import { t } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { projectLabel, repoKey, usePageKeys } from "./pages-kit.ts"
import { ArchiveFlags, archiveLabel, useArchiveSubmit } from "./rail-archive.tsx"
import { openMenu } from "./rail-view.tsx"
import { isNoProject } from "./rail.ts"
import { taskMenu } from "./row-actions.tsx"
import { SessionRecap } from "./session-recap-view.tsx"
import { type SessionsTab, matchesSession, sessionRepos, sessionRows } from "./sessions-data.ts"
import { useStore } from "./store.ts"
import { archiveFlow } from "./task-flows.tsx"
import { tc } from "./tui-copy.ts"
import { page, sessionsRepo, tuckRare } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import {
  PAGE,
  PAGE_SCROLL,
  PAGE_TITLE,
  PG_GROW,
  PG_ISSUE_LINE,
  PG_ISSUE_NUM,
  PG_LIST,
  PG_TOP,
  pgHintClass,
} from "./ui/page.ts"
import { SETTINGS_SEARCH_ICON, SETTINGS_SEARCH_WRAP, TOOLBAR_SEARCH_INPUT } from "./ui/settings.ts"
import { Pending, staleClass } from "./ui/stale.tsx"
import { Tabs } from "./ui/tabs.tsx"
import { TOOLBAR_HEIGHT } from "./ui/toolbar.ts"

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
  const repos = sessionRepos(payload)
  const repo = scope === "" ? null : scope
  const active = sessionRows(payload, repo, "active")
  const archived = sessionRows(payload, repo, "archived")
  const needle = query.trim().toLowerCase()
  const rows = (tab === "active" ? active : archived).filter((task) => matchesSession(task, needle))
  if (picked) rows.sort((a, b) => Number(b.pr?.lifecycle === "merged") - Number(a.pr?.lifecycle === "merged"))
  const plan = picked && archivePlan(model, picked)
  const chosen = plan ? active.filter((task) => picked?.has(task.id) && !plan.blocked.has(task.id)) : []
  const hidden = needle ? chosen.filter((task) => !matchesSession(task, needle)).length : 0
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
      <div className={PG_TOP}>
        <h1 className={PAGE_TITLE}>{t("sessions.title")}</h1>
        <span className={`mono touch:empty:hidden! text-muted-foreground ${pgHintClass(true)}`}>
          {repo ? projectLabel(repo, repos) : t("sessions.allProjects")}
        </span>
      </div>
      <div
        data-align-controls
        className="my-3 flex flex-wrap items-center justify-between gap-2 border-b-hairline border-line pb-3"
      >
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
          <div className={`${SETTINGS_SEARCH_WRAP} min-w-0 w-60 narrow:flex-1`}>
            <IconSearch className={SETTINGS_SEARCH_ICON} aria-hidden="true" />
            <input
              type="search"
              className={TOOLBAR_SEARCH_INPUT}
              aria-label={t("menu.archiveSearch")}
              placeholder={t("menu.searchSessions")}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setCursor(0)
              }}
            />
          </div>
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
                <IconSelect aria-hidden="true" className="size-3.5" />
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
        <Pending rows={6} row="h-11" className="mt-2.5" />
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
                className={`flex items-center gap-2 rounded-sm px-2.5 py-1.5 cursor-pointer ${index === at ? "bg-menu" : "hover:bg-hover"}`}
                onClick={() => open(task.id)}
                onContextMenu={(e) => {
                  setCursor(index)
                  openMenu(e, tuckRare(taskMenu(model, task, null), t("menu.more")))
                }}
              >
                <div className={`${PG_ISSUE_LINE} flex-1`}>
                  <span className={`flex flex-col ${PG_GROW}`} title={task.label}>
                    <span className="truncate">{task.label}</span>
                    {tab === "archived" && task.branch && (
                      <span className="truncate font-mono text-meta text-muted-foreground">{task.branch}</span>
                    )}
                  </span>
                  {repo === null && !isNoProject(task) ? (
                    <span className={`mono text-meta ${PG_ISSUE_NUM}`}>
                      {isBot(task) ? t("bots.group") : projectLabel(task.repo, repos)}
                    </span>
                  ) : null}
                  <span className={`mono text-meta ${PG_ISSUE_NUM}`}>
                    {Number.isFinite(changed) ? relativeAge(changed, now) : ""}
                  </span>
                </div>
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
                    <IconArchiveOff className="size-3.5" aria-hidden="true" />
                  </Button>
                )}
              </div>
            )
          })}
        </div>
      )}
      {!picked && <p className="mt-2.5 mb-0 text-meta text-subtle touch:hidden">{t("sessions.keys")}</p>}
    </div>
  )
}
