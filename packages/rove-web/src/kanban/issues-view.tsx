import { relativeAge } from "@sma1lboy/rove-core/lib/pure/display/relative-time.ts"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { useEffect, useMemo, useRef, useState } from "react"

import { t } from "../i18n/index.ts"
import { touchHint } from "../keys/key-hints.ts"
import { lastReply, recall, remember, replyAge, requestRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import {
  errorMessage,
  fill,
  projectLabel,
  repoKey,
  useCopy,
  usePageFocus,
  usePageKeys,
  useSelectedRepo,
  useTaskRepos,
} from "../mods/pages-kit.ts"
import { SourceSwitch } from "../rail/source-switch.tsx"
import { ReviewQueueView } from "../review/review-queue-view.tsx"
import { issuesSource } from "../review/review-queue.ts"
import { useNarrow } from "../shell/layout.ts"
import { useStore } from "../store.ts"
import { page, toast } from "../ui.ts"
import { SectionPending } from "../ui/controls/stale.tsx"
import { Page, PageEmpty } from "../ui/shell/page-frame.tsx"
import {
  PG_GROW,
  PG_LIST,
  PG_NOTICE,
  PG_ROW_LINE,
  PG_ROW_SUB,
  PG_ROW_WHEN,
  pgRowClass,
  pgRowNameClass,
} from "../ui/shell/page.ts"
import { ProjectPick } from "../ui/shell/project-pick.tsx"
import { IssueSheet } from "./issue-sheet.tsx"

const LIMIT = 30
const ISSUES_FRESH_MS = 15_000

interface WorkItem {
  readonly number: number
  readonly title: string
  readonly author?: string
  readonly labels: readonly string[]
  readonly updatedAt: string
}

function useErrorHint() {
  const { items } = useCopy()
  return (error: string) => {
    const colon = error.indexOf(": ")
    switch (colon >= 0 ? error.slice(0, colon) : "failed") {
      case "no-remote":
        return items.errorHint.noRemote
      case "gh-missing":
        return items.errorHint.ghMissing
      case "auth":
        return items.errorHint.auth
      default:
        return error
    }
  }
}

function IssueList({ model }: { model: AppModel }) {
  const { items: copy, nav } = useCopy()
  const hint = useErrorHint()
  const c = model.client
  const payload = useStore(model.tasks)
  const repos = useTaskRepos(model)
  const focusRepo = useSelectedRepo(model)
  const [repoIndex, setRepoIndex] = useState(() => {
    const at = focusRepo ? repos.findIndex((repo) => repoKey(repo) === repoKey(focusRepo)) : -1
    return Math.max(0, at)
  })
  const repo = repos[repoIndex]
  const listKey = (forRepo: string, onlyMine: boolean) => ({
    repo: forRepo,
    limit: LIMIT,
    ...(onlyMine ? { assignee: "@me" } : {}),
  })
  type Links = { links: { number: number; taskId: string }[] }
  const linkMap = (reply: Links) => Object.fromEntries(reply.links.map((link) => [link.number, link.taskId]))
  const [kept] = useState(() => (repo ? recall<{ items: WorkItem[] }>(c, "workitem.list", listKey(repo, false)) : null))
  const [items, setItems] = useState<readonly WorkItem[] | null>(kept?.value?.items ?? null)
  const [stale, setStale] = useState(() => {
    if (!repo || kept?.value === undefined) return false
    if (kept.kept) return true
    const age = replyAge(c, "workitem.list", listKey(repo, false))
    return age === null || age >= ISSUES_FRESH_MS
  })
  const [links, setLinks] = useState<Readonly<Record<number, string>>>(() => {
    const last = repo ? lastReply<Links>(c, "workitem.links", { repo }) : undefined
    return last ? linkMap(last) : {}
  })
  const [error, setError] = useState<string | null>(null)
  const [mine, setMine] = useState(false)
  const [reloadTick, setReloadTick] = useState(0)
  const [cursor, setCursor] = useState(0)
  const [starting, setStarting] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [peek, setPeek] = useState<number | null>(null)
  const narrow = useNarrow()
  const root = usePageFocus()
  const refresh = useRef(false)

  // biome-ignore lint/correctness/useExhaustiveDependencies: reloadTick is a trigger the body doesn't read
  useEffect(() => {
    let live = true
    if (!repo) {
      setItems([])
      return
    }
    setError(null)
    const forced = refresh.current
    refresh.current = false
    const key = listKey(repo, mine)
    const last = recall<{ items: WorkItem[] }>(c, "workitem.list", key)
    const age = forced ? null : replyAge(c, "workitem.list", key)
    const isFresh = !last.kept && last.value !== undefined && age !== null && age < ISSUES_FRESH_MS
    setItems(last.value?.items ?? null)
    setStale(last.value !== undefined && !isFresh)
    const req = forced
      ? c
          .request<{ items: WorkItem[] }>("workitem.list", { ...key, refresh: true })
          .then((res) => remember(c, "workitem.list", key, res))
      : requestRemembered<{ items: WorkItem[] }>(c, "workitem.list", key, { freshMs: ISSUES_FRESH_MS })
    req
      .then((res) => {
        if (!live) return
        setItems(res.items)
        setStale(false)
      })
      .catch((err: unknown) => {
        if (!live) return
        setError(errorMessage(err))
        setItems([])
        setStale(false)
      })
    return () => {
      live = false
    }
  }, [c, repo, mine, reloadTick])

  // biome-ignore lint/correctness/useExhaustiveDependencies: reloadTick and task count refresh local issue links only
  useEffect(() => {
    let live = true
    if (!repo) return
    requestRemembered<Links>(c, "workitem.links", { repo })
      .then((res) => live && setLinks(linkMap(res)))
      .catch(() => live && setLinks({}))
    return () => {
      live = false
    }
  }, [c, repo, reloadTick, payload?.tasks.length])

  const rows = items ?? []
  const at = Math.min(cursor, Math.max(0, rows.length - 1))
  // biome-ignore lint/correctness/useExhaustiveDependencies: repo/filter are triggers
  useEffect(() => setNotice(null), [repo, mine])
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    list.current?.querySelector(`[data-row="${at}"]`)?.scrollIntoView({ block: "nearest" })
  }, [at])

  const taskLabels = useMemo(
    () => new Map((payload?.tasks ?? []).map((task) => [task.id, task.label])),
    [payload?.tasks],
  )
  const titleOf = (taskId: string) => taskLabels.get(taskId) ?? taskId
  const openTask = (taskId: string) => {
    page.set(null)
    model.select(taskId)
  }

  const startSelected = () => {
    const item = rows[at]
    if (item) void start(item)
  }
  const start = async (item: WorkItem) => {
    if (!repo || starting) return
    const linked = links[item.number]
    if (linked) {
      setNotice(fill(copy.openingLinked, { title: titleOf(linked) }))
      openTask(linked)
      return
    }
    setStarting(true)
    setNotice(fill(copy.starting, { number: item.number }))
    try {
      /* act-ok: 3 start button has busy */
      const res = await c.request<{ started: boolean; taskId: string; title?: string }>("workitem.start", {
        repo,
        number: item.number,
      })
      if (res.started) openTask(res.taskId)
      else setNotice(fill(copy.startedNoEngine, { title: res.title ?? item.title }))
    } catch (err) {
      setNotice(null)
      toast(fill(copy.startFailed, { number: item.number, error: errorMessage(err) }), "error")
    } finally {
      setStarting(false)
    }
  }

  usePageKeys((e) => {
    if (e.ctrlKey) {
      if (e.key !== "c") return false
      page.set(null)
      return true
    }
    switch (e.key) {
      case "Escape":
      case "q":
        page.set(null)
        return true
      case "j":
      case "ArrowDown":
        setCursor(Math.min(rows.length - 1, at + 1))
        return true
      case "k":
      case "ArrowUp":
        setCursor(Math.max(0, at - 1))
        return true
      case "Tab":
        setRepoIndex((i) => (repos.length ? (i + (e.shiftKey ? repos.length - 1 : 1)) % repos.length : 0))
        return true
      case "a":
        setMine((on) => !on)
        return true
      case "r":
        refresh.current = true
        setReloadTick((n) => n + 1)
        return true
      case "Enter":
        startSelected()
        return true
      default:
        return false
    }
  })

  const now = Date.now()
  const age = (item: WorkItem) => {
    const updated = Date.parse(item.updatedAt)
    return Number.isFinite(updated) ? relativeAge(updated, now) : ""
  }
  const peeked = narrow ? rows.find((item) => item.number === peek) : undefined
  const body = (
    <>
      {error || items === null ? (
        <SectionPending
          failed={error !== null}
          error={error ? touchHint(hint(error)) : ""}
          rows={6}
          row="h-11"
          onRetry={() => {
            refresh.current = true
            setReloadTick((n) => n + 1)
          }}
        />
      ) : !repo ? (
        <PageEmpty>{t("pages.issuesNoWorkspace")}</PageEmpty>
      ) : rows.length === 0 ? (
        <PageEmpty action={mine ? { label: t("pages.issuesShowAll"), onClick: () => setMine(false) } : undefined}>
          {mine ? t("pages.issuesNoneMine") : copy.empty}
        </PageEmpty>
      ) : (
        <div
          key={`${repo} ${mine}`}
          className={`${PG_LIST} ${staleClass(stale)}`}
          aria-busy={stale || undefined}
          ref={list}
        >
          {rows.map((item, index) => {
            const linked = links[item.number]
            const updated = Date.parse(item.updatedAt)
            return (
              // biome-ignore lint/a11y/useKeyWithClickEvents: the page's keys (j/k) move the cursor
              <div
                key={item.number}
                data-row={index}
                className={pgRowClass(index === at)}
                onClick={() => {
                  if (narrow) {
                    setCursor(index)
                    setPeek(item.number)
                  } else if (index === at) startSelected()
                  else setCursor(index)
                }}
              >
                <span className={PG_ROW_LINE}>
                  <span className={pgRowNameClass(false)}>{item.title}</span>
                  <span className={PG_ROW_WHEN}>{Number.isFinite(updated) ? relativeAge(updated, now) : ""}</span>
                </span>
                <span className={PG_ROW_SUB}>
                  <span className={PG_GROW}>
                    {[`#${item.number}`, item.author, ...item.labels.slice(0, 2)].filter(Boolean).join(" · ")}
                  </span>
                  {linked && <span>{fill(copy.linkedChip, { title: titleOf(linked) })}</span>}
                </span>
              </div>
            )
          })}
        </div>
      )}
      {notice && <p className={`text-muted-foreground ${PG_NOTICE}`}>{notice}</p>}
      {peeked && (
        <IssueSheet
          item={{ ...peeked, age: age(peeked) }}
          linked={links[peeked.number] ? titleOf(links[peeked.number]) : null}
          busy={starting}
          onGo={() => void start(peeked)}
          onClose={() => setPeek(null)}
        />
      )}
    </>
  )
  return (
    <Page
      title={nav.issues}
      note={[repo ? (repos.length > 1 ? "" : projectLabel(repo, repos)) : copy.noRepo, mine ? copy.assignedFilter : ""]
        .filter(Boolean)
        .join(" · ")}
      tools={
        <>
          {repo && repos.length > 1 && (
            <ProjectPick repos={repos} value={repo} onPick={(next) => setRepoIndex(repos.indexOf(next))} />
          )}
          <SourceSwitch />
        </>
      }
      rootRef={root}
    >
      {body}
    </Page>
  )
}

export function IssuesView({ model }: { model: AppModel }) {
  const source = useStore(issuesSource)
  return source === "reviews" ? <ReviewQueueView model={model} /> : <IssueList model={model} />
}
