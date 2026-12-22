import {
  type IssueBoardColumn,
  applyBoardAttention,
  buildIssueBoard,
} from "@sma1lboy/rove-core/state/issues/issue-board.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { useEffect, useMemo, useRef, useState } from "react"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { fill, projectLabel, useCopy, usePageFocus, useReload, useSelectedRepo } from "../mods/pages-kit.ts"
import { useNarrow } from "../shell/layout.ts"
import { useStore } from "../store.ts"
import { toast } from "../ui.ts"
import { Pending } from "../ui/controls/stale.tsx"
import {
  KB_BOARD,
  KB_CARDS,
  KB_CARDS_NOTE,
  KB_EMPTY,
  KB_LANE_ATTENTION,
  KB_LANE_COUNT,
  KB_LANE_HEAD,
  KB_PAGE,
  KB_PROJECT,
  KB_PROJECT_NAME,
  KB_SINGLE,
  KB_STRIP,
  KB_TOP,
  KB_TOP_TITLE,
  kbLaneClass,
  kbLaneDotClass,
  kbStripTabClass,
} from "../ui/pages/kanban.ts"
import { PhonePage } from "../ui/phone/phone.tsx"
import { PAGE } from "../ui/shell/page.ts"
import { useKanbanActions, useKanbanKeys } from "./kanban-actions.tsx"
import type { Issue } from "./kanban-drawer.tsx"
import { Card, TONE, useBoards, useCardFocus, useEngines } from "./kanban-parts.tsx"

const POLL_MS = 5_000
const MIN_BOARD_PX = 760

export function KanbanView({ model }: { model: AppModel }) {
  const { kanban, group, nav } = useCopy()
  const phone = useNarrow()
  const [tick, reload] = useReload(POLL_MS)
  const { boards, stale } = useBoards(model, tick)
  const { engines, defaultEngine } = useEngines(model)
  const payload = useStore(model.tasks)
  const selectedRepo = useSelectedRepo(model)
  const [activeRepo, setActiveRepo] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const root = usePageFocus()
  const [narrow, setNarrow] = useState(false)
  useEffect(() => {
    const el = root.current
    if (!el) return
    const observer = new ResizeObserver(() => setNarrow(el.clientWidth < MIN_BOARD_PX))
    observer.observe(el)
    return () => observer.disconnect()
  }, [root])

  const list = boards ?? []
  const landing = selectedRepo
    ? list.find((b) => b.repoRoot.replace(/^\/private\//, "/") === selectedRepo.replace(/^\/private\//, "/"))
    : undefined
  const index = Math.max(
    0,
    list.findIndex((b) => b.repoRoot === (activeRepo ?? landing?.repoRoot)),
  )
  const board = list[index]
  const repoRoots = list.map((b) => b.repoRoot)

  const errorKey = list
    .filter((b) => b.readError)
    .map((b) => `${b.repoRoot}\0${b.readError}`)
    .join("\n")
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the error set; list is new every render
  useEffect(() => {
    for (const b of list) {
      if (b.readError) {
        toast(fill(kanban.readFailedToast, { repo: projectLabel(b.repoRoot, repoRoots), error: b.readError }), "error")
      }
    }
  }, [errorKey])

  const tasks = payload?.tasks
  const groupByTask = useMemo(() => {
    const map = new Map<string, string | undefined>()
    for (const task of tasks ?? []) map.set(task.id, task.group)
    return map
  }, [tasks])
  const { columns, attentionCount } = useMemo(
    () =>
      applyBoardAttention(
        board ? buildIssueBoard(board.issues, groupByTask.size === 0 ? undefined : (id) => groupByTask.has(id)) : [],
        (taskId) => groupByTask.get(taskId) === "waiting-on-you",
      ),
    [board, groupByTask],
  )
  const laneLabel = {
    backlog: kanban.column.backlog,
    in_progress: kanban.column.inProgress,
    parked: kanban.column.parked,
    done: kanban.column.done,
  }
  const badgeOf = (issue: Issue, column: IssueBoardColumn["key"]) => {
    const g =
      issue.taskId && (column === "in_progress" || column === "parked") ? groupByTask.get(issue.taskId) : undefined
    const label =
      g === "waiting-on-you"
        ? group.waitingOnYou
        : g === "landing"
          ? group.landing
          : g === "ready-for-review"
            ? group.readyForReview
            : g === "working"
              ? group.working
              : null
    return g && label ? { label, tone: TONE[g] ?? "text-muted-foreground" } : null
  }

  const { openDetail, openIntake, requestDelete, openMenuFor } = useKanbanActions({
    model,
    board,
    kanban,
    engines,
    defaultEngine,
    selectedId,
    setSelectedId,
    reload,
  })
  useCardFocus(boards, board?.repoRoot, setActiveRepo, openDetail)

  const cycleProject = (delta: number) => {
    if (list.length === 0) return
    setActiveRepo(list[(index + delta + list.length) % list.length]?.repoRoot ?? null)
    setSelectedId(null)
  }
  useKanbanKeys({
    board,
    columns,
    selectedId,
    setSelectedId,
    cycleProject,
    reload,
    openDetail,
    openIntake,
    requestDelete,
  })

  const scroller = useRef<HTMLDivElement>(null)
  useEffect(() => {
    scroller.current?.querySelector(`[data-issue="${selectedId}"]`)?.scrollIntoView({ block: "nearest" })
  }, [selectedId])

  const activeLane =
    columns.find((col) => col.issues.some((issue) => issue.id === selectedId)) ??
    columns.find((col) => col.issues.length > 0) ??
    columns[0]
  const lane = (col: IssueBoardColumn, header: boolean) => (
    <section key={col.key} className={kbLaneClass(!header)}>
      {header && (
        <h2 className={KB_LANE_HEAD}>
          <span className={kbLaneDotClass(col.key)} />
          {laneLabel[col.key]}
          <span className={KB_LANE_COUNT}>{col.issues.length + col.hiddenCount}</span>
          {col.key === "in_progress" && attentionCount > 0 && (
            <span className={KB_LANE_ATTENTION}>{fill(kanban.attention, { count: String(attentionCount) })}</span>
          )}
        </h2>
      )}
      <div className={KB_CARDS}>
        {col.issues.map((issue) => (
          <Card
            key={issue.id}
            issue={issue}
            column={col.key}
            selected={issue.id === selectedId}
            badge={badgeOf(issue, col.key)}
            onSelect={() => setSelectedId(issue.id)}
            onOpen={() => openDetail(issue)}
            onMenu={(x, y) => openMenuFor(issue, x, y)}
          />
        ))}
        {col.issues.length === 0 && col.hiddenCount === 0 && (
          <p className={`text-muted-foreground ${KB_CARDS_NOTE}`}>{kanban.columnEmpty}</p>
        )}
        {col.hiddenCount > 0 && (
          <p className={`text-muted-foreground ${KB_CARDS_NOTE}`}>
            {fill(kanban.more, { count: String(col.hiddenCount) })}
          </p>
        )}
      </div>
    </section>
  )

  const body =
    boards === null ? (
      <Pending rows={6} row="h-14" />
    ) : !board ? (
      <p className="text-muted-foreground">{kanban.noRepos}</p>
    ) : (
      <>
        {phone && (
          <div className={KB_PROJECT}>
            <button type="button" className={KB_PROJECT_NAME} onClick={() => cycleProject(1)}>
              {projectLabel(board.repoRoot, repoRoots)}
              {list.length > 1 && <span className="text-muted-foreground">{` ${index + 1}/${list.length}`}</span>}
            </button>
            {board.issues.length === 0 && !board.readError && (
              <span className={`text-muted-foreground ${KB_EMPTY}`}>{kanban.empty}</span>
            )}
          </div>
        )}
        {board.readError ? (
          <p className="text-error">
            {fill(kanban.readFailed, { error: board.readError })}{" "}
            <Button onClick={reload}>{t("settings.retry")}</Button>
          </p>
        ) : narrow && activeLane ? (
          <div
            key={board.repoRoot}
            className={`${KB_SINGLE} ${staleClass(stale)}`}
            aria-busy={stale || undefined}
            ref={scroller}
          >
            <div className={`mono ${KB_STRIP}`}>
              {columns.map((col) => (
                <button
                  type="button"
                  key={col.key}
                  className={kbStripTabClass(col.key === activeLane.key)}
                  onClick={() => {
                    const first = col.issues[0]
                    if (first) setSelectedId(first.id)
                  }}
                >
                  <span className={kbLaneDotClass(col.key)} />
                  {laneLabel[col.key]}
                  <span className={KB_LANE_COUNT}>{col.issues.length + col.hiddenCount}</span>
                  {col.key === "in_progress" && attentionCount > 0 && (
                    <span className="text-warning" title={fill(kanban.attention, { count: String(attentionCount) })}>
                      !{attentionCount}
                    </span>
                  )}
                </button>
              ))}
            </div>
            {lane(activeLane, false)}
          </div>
        ) : (
          <div
            key={board.repoRoot}
            className={`${KB_BOARD} ${staleClass(stale)}`}
            aria-busy={stale || undefined}
            ref={scroller}
          >
            {columns.map((col) => lane(col, true))}
          </div>
        )}
      </>
    )
  if (phone)
    return (
      <PhonePage
        title={nav.kanban}
        rootRef={root}
        primary={board ? { label: t("pages.newCard"), onClick: openIntake } : undefined}
      >
        {body}
      </PhonePage>
    )
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: the page takes the TUI page keys while focused
    <div className={`${PAGE} ${KB_PAGE}`} tabIndex={0} ref={root}>
      <div className={KB_TOP}>
        <h1 className={KB_TOP_TITLE}>{kanban.title}</h1>
        {board && (
          <Button variant="pill" className="max-w-full" title={board.repoRoot} onClick={() => cycleProject(1)}>
            <span className="truncate">{projectLabel(board.repoRoot, repoRoots)}</span>
            {list.length > 1 && <span className="text-subtle">{`${index + 1}/${list.length}`}</span>}
          </Button>
        )}
        {board && board.issues.length === 0 && !board.readError && (
          <span className="text-meta text-muted-foreground">{kanban.empty}</span>
        )}
        <Button tone="primary" className="ml-auto whitespace-nowrap" disabled={!board} onClick={openIntake}>
          {t("pages.newCard")}
        </Button>
      </div>
      {body}
    </div>
  )
}
