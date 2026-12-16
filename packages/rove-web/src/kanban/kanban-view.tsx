import {
  type IssueBoardColumn,
  applyBoardAttention,
  buildIssueBoard,
  moveBoardSelection,
} from "@sma1lboy/rove-core/state/issue-board.ts"
import { useEffect, useRef, useState } from "react"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import {
  errorMessage,
  fill,
  projectLabel,
  useCopy,
  usePageFocus,
  usePageKeys,
  useReload,
  useSelectedRepo,
} from "../mods/pages-kit.ts"
import { useStore } from "../store.ts"
import { type MenuItem, dialog, menu, page, toast } from "../ui.ts"
import { ConfirmDialog, errorText } from "../ui/dialogs.tsx"
import { ISSUE_STATUSES, type Issue, IssueDrawer, type IssueStatus, type Outcome } from "./kanban-drawer.tsx"
import { type Placement, startStory } from "./kanban-start.ts"

import { useNarrow } from "../shell/layout.ts"
import { Button } from "../ui/button.tsx"
import { PAGE } from "../ui/page.ts"
import { PhonePage } from "../ui/phone.tsx"
import { Pending, staleClass } from "../ui/stale.tsx"
import { type Board, Card, TONE, useBoards, useCardFocus, useEngines } from "./kanban-parts.tsx"
const POLL_MS = 5_000
const MIN_BOARD_PX = 760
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
} from "../ui/kanban.ts"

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

  const tasks = payload?.tasks ?? []
  const known = new Set(tasks.map((task) => task.id))
  const groupOf = (taskId: string) => tasks.find((task) => task.id === taskId)?.group
  const { columns, attentionCount } = applyBoardAttention(
    board ? buildIssueBoard(board.issues, known.size === 0 ? undefined : (id) => known.has(id)) : [],
    (taskId) => groupOf(taskId) === "waiting-on-you",
  )
  const laneLabel = {
    backlog: kanban.column.backlog,
    in_progress: kanban.column.inProgress,
    parked: kanban.column.parked,
    done: kanban.column.done,
  }
  const badgeOf = (issue: Issue, column: IssueBoardColumn["key"]) => {
    const g = issue.taskId && (column === "in_progress" || column === "parked") ? groupOf(issue.taskId) : undefined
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

  const mutate = async (op: string, args: Record<string, unknown>, failed: string, id: number) => {
    try {
      return await model.client.request<Board>(op, { repo: board?.repoRoot, ...args })
    } catch (err) {
      toast(fill(failed, { id: String(id), error: errorMessage(err) }), "error")
      return null
    } finally {
      reload()
    }
  }
  const setStatus = (issue: Issue, status: IssueStatus) =>
    mutate("issue.setStatus", { id: issue.id, status }, kanban.statusFailed, issue.id)

  const openTask = (taskId: string) => {
    page.set(null)
    model.select(taskId)
  }

  const start = async (repo: string, issue: Issue, choice: { engine: string; placement: Placement; jump: boolean }) => {
    try {
      const res = await startStory(model.client, { repo, issue, engine: choice.engine, placement: choice.placement })
      for (const warning of res.warnings) {
        toast(
          fill(warning.kind === "link" ? kanban.linkFailed : kanban.statusFailed, {
            id: String(issue.id),
            error: warning.error,
          }),
          "error",
        )
      }
      if (choice.jump) {
        page.set(null)
        model.selectWhenListed(res.taskId)
      } else {
        toast(fill(kanban.detail.startedBackground, { title: `#${issue.id} ${issue.title}` }))
      }
    } catch (err) {
      toast(errorText(err), "error")
    } finally {
      reload()
    }
  }

  const finishDetail = async (issue: Issue, outcome: Outcome) => {
    if (!board) return
    if (outcome.kind === "create") return
    const patch: { title?: string; body?: string } = {}
    if (outcome.title !== issue.title) patch.title = outcome.title
    if (outcome.body !== issue.body) patch.body = outcome.body
    if (patch.title !== undefined || patch.body !== undefined) {
      await mutate("issue.update", { id: issue.id, ...patch }, kanban.updateFailed, issue.id)
    }
    if (outcome.status !== issue.status) await setStatus(issue, outcome.status)
    if (outcome.kind === "open") openTask(outcome.taskId)
    else if (outcome.kind === "unlink") {
      await mutate("issue.update", { id: issue.id, task: "none" }, kanban.unlinkFailed, issue.id)
    } else if (outcome.kind === "start") {
      await start(board.repoRoot, { ...issue, ...patch }, outcome)
    }
  }

  const openDetail = (issue: Issue) => {
    if (!board) return
    setSelectedId(issue.id)
    dialog.set(
      <IssueDrawer
        model={model}
        issue={issue}
        mode="detail"
        engines={engines}
        defaultEngine={defaultEngine}
        onOutcome={(outcome) => void finishDetail(issue, outcome)}
      />,
    )
  }

  useCardFocus(boards, board?.repoRoot, setActiveRepo, openDetail)

  const openIntake = () => {
    if (!board) return
    const repo = board.repoRoot
    const blank: Issue = {
      id: board.nextId,
      title: "",
      status: "open",
      created: new Date().toISOString().slice(0, 10),
      body: "",
    }
    dialog.set(
      <IssueDrawer
        model={model}
        issue={blank}
        mode="create"
        engines={engines}
        defaultEngine={defaultEngine}
        onOutcome={(outcome) => {
          if (outcome.kind !== "create") return
          void (async () => {
            try {
              const state = await model.client.request<Board>("issue.create", {
                repo,
                title: outcome.title,
                body: outcome.body,
              })
              reload()
              if (!outcome.start) return
              const created =
                state.issues.find((entry) => entry.id === blank.id) ??
                state.issues.reduce<Issue | null>((max, entry) => (max && max.id > entry.id ? max : entry), null)
              if (created) await start(repo, created, outcome.start)
            } catch (err) {
              toast(fill(kanban.createFailed, { error: errorMessage(err) }), "error")
            }
          })()
        }}
      />,
    )
  }

  const requestDelete = (issue = board?.issues.find((entry) => entry.id === selectedId)) => {
    if (!board || !issue) return
    const repo = board.repoRoot
    dialog.set(
      <ConfirmDialog
        title={fill(kanban.confirmDelete.title, { id: String(issue.id) })}
        body={fill(kanban.confirmDelete.body, { title: issue.title })}
        confirmLabel={t("pages.deleteIssue")}
        onConfirm={async () => {
          try {
            await model.client.request("issue.delete", { repo, id: issue.id })
            setSelectedId(null)
          } catch (err) {
            toast(fill(kanban.deleteFailed, { id: String(issue.id), error: errorMessage(err) }), "error")
          } finally {
            reload()
          }
        }}
      />,
    )
  }

  const cycleProject = (delta: number) => {
    if (list.length === 0) return
    setActiveRepo(list[(index + delta + list.length) % list.length]?.repoRoot ?? null)
    setSelectedId(null)
  }
  const moveCursor = (dir: "up" | "down" | "left" | "right") => {
    const next = moveBoardSelection(columns, selectedId, dir)
    if (next != null) setSelectedId(next)
  }
  const moveOrCycle = (dir: "left" | "right") =>
    columns.some((column) => column.issues.length > 0) ? moveCursor(dir) : cycleProject(dir === "left" ? -1 : 1)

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
      case "r":
        reload()
        return true
      case "Tab":
        cycleProject(e.shiftKey ? -1 : 1)
        return true
      case "ArrowUp":
        moveCursor("up")
        return true
      case "ArrowDown":
        moveCursor("down")
        return true
      case "ArrowRight":
      case "l":
        moveOrCycle("right")
        return true
      case "ArrowLeft":
      case "h":
        moveOrCycle("left")
        return true
      case "Enter": {
        const issue = board?.issues.find((entry) => entry.id === selectedId)
        if (issue) openDetail(issue)
        return true
      }
      case "n":
        openIntake()
        return true
      case "d":
        requestDelete()
        return true
      default:
        return false
    }
  })

  const scroller = useRef<HTMLDivElement>(null)
  useEffect(() => {
    scroller.current?.querySelector(`[data-issue="${selectedId}"]`)?.scrollIntoView({ block: "nearest" })
  }, [selectedId])

  const openMenuFor = (issue: Issue, x: number, y: number) => {
    setSelectedId(issue.id)
    menu.set({
      x,
      y,
      items: ISSUE_STATUSES.filter((status) => status !== issue.status)
        .map(
          (status): MenuItem => ({
            label: fill(kanban.menu.setStatus, { status: kanban.detail.status[status] }),
            run: () => void setStatus(issue, status),
          }),
        )
        .concat([{ label: t("pages.deleteIssue"), danger: true, section: "danger", run: () => requestDelete(issue) }]),
    })
  }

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
