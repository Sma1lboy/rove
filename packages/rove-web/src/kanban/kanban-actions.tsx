import { type IssueBoardColumn, moveBoardSelection } from "@sma1lboy/rove-core/state/issues/issue-board.ts"
import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import type { PickerEngine } from "../engine-pick/engine-set.ts"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { errorMessage, fill, type useCopy, usePageKeys } from "../mods/pages-kit.ts"
import { type MenuItem, dialog, menu, page, toast } from "../ui.ts"
import { ConfirmDialog } from "../ui/controls/dialogs.tsx"
import {
  ISSUE_STATUSES,
  type Issue,
  IssueDrawer,
  type IssueStatus,
  type Outcome,
  type StartChoice,
} from "./kanban-drawer.tsx"
import type { Board } from "./kanban-parts.tsx"
import { startStory } from "./kanban-start.ts"

export function useKanbanActions(args: {
  model: AppModel
  board: Board | undefined
  kanban: ReturnType<typeof useCopy>["kanban"]
  engines: readonly PickerEngine[]
  defaultEngine: string
  selectedId: number | null
  setSelectedId: (id: number | null) => void
  reload: () => void
}) {
  const { model, board, kanban, engines, defaultEngine, selectedId, setSelectedId, reload } = args

  const mutate = async (op: string, params: Record<string, unknown>, failed: string, id: number) => {
    try {
      return await model.client.request<Board>(op, { repo: board?.repoRoot, ...params })
    } catch (err) {
      toast(fill(failed, { id: String(id), error: errorMessage(err) }), "error")
      return null
    } finally {
      reload()
    }
  }
  const setStatus = (issue: Issue, status: IssueStatus) =>
    /* act-ok: 3 board action has pending state */
    mutate("issue.setStatus", { id: issue.id, status }, kanban.statusFailed, issue.id)

  const openTask = (taskId: string) => {
    page.set(null)
    model.select(taskId)
  }

  const start = async (repo: string, issue: Issue, { jump, ...choice }: StartChoice) => {
    try {
      const res = await startStory(model.client, { repo, issue, ...choice })
      for (const warning of res.warnings) {
        toast(
          fill(warning.kind === "link" ? kanban.linkFailed : kanban.statusFailed, {
            id: String(issue.id),
            error: warning.error,
          }),
          "error",
        )
      }
      if (jump) {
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
      try {
        /* act-ok: 3 issue dialog has busy */
        await model.client.request<Board>("issue.update", { repo: board.repoRoot, id: issue.id, ...patch })
      } catch (err) {
        throw new Error(fill(kanban.updateFailed, { id: String(issue.id), error: errorMessage(err) }))
      } finally {
        reload()
      }
    }
    void afterSave(issue, { ...issue, ...patch }, outcome, board.repoRoot)
  }

  const afterSave = async (issue: Issue, saved: Issue, outcome: Exclude<Outcome, { kind: "create" }>, repo: string) => {
    if (outcome.status !== issue.status) await setStatus(issue, outcome.status)
    if (outcome.kind === "open") openTask(outcome.taskId)
    else if (outcome.kind === "unlink") {
      /* act-ok: 3 issue dialog has busy */
      await mutate("issue.update", { id: issue.id, task: "none" }, kanban.unlinkFailed, issue.id)
    } else if (outcome.kind === "start") {
      await start(repo, saved, outcome)
    }
  }

  const openDetail = (issue: Issue) => {
    if (!board) return
    setSelectedId(issue.id)
    dialog.set(
      <IssueDrawer
        model={model}
        repo={board.repoRoot}
        issue={issue}
        mode="detail"
        engines={engines}
        defaultEngine={defaultEngine}
        onOutcome={(outcome) => finishDetail(issue, outcome)}
      />,
    )
  }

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
        repo={repo}
        issue={blank}
        mode="create"
        engines={engines}
        defaultEngine={defaultEngine}
        onOutcome={async (outcome) => {
          if (outcome.kind !== "create") return
          const state = await model.client
            /* act-ok: 3 issue dialog has busy */
            .request<Board>("issue.create", { repo, title: outcome.title, body: outcome.body })
            .catch((err) => {
              throw new Error(fill(kanban.createFailed, { error: errorMessage(err) }))
            })
          reload()
          if (!outcome.start) return
          const created =
            state.issues.find((entry) => entry.id === blank.id) ??
            state.issues.reduce<Issue | null>((max, entry) => (max && max.id > entry.id ? max : entry), null)
          if (created) void start(repo, created, outcome.start)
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

  return { openDetail, openIntake, requestDelete, openMenuFor }
}

export function useKanbanKeys(args: {
  board: Board | undefined
  columns: readonly IssueBoardColumn[]
  selectedId: number | null
  setSelectedId: (id: number | null) => void
  cycleProject: (delta: number) => void
  reload: () => void
  openDetail: (issue: Issue) => void
  openIntake: () => void
  requestDelete: () => void
}) {
  const { board, columns, selectedId, setSelectedId, cycleProject, reload, openDetail, openIntake, requestDelete } =
    args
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
}
