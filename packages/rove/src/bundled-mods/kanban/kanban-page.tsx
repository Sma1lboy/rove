/** @jsxImportSource @opentui/react */
import { type BoxRenderable, TextAttributes } from "@opentui/core"
import type { RemoteOrchestrator, TaskEngineState } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import type { TaskGroup } from "@sma1lboy/rove-core/lib/node/task-group.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/task.ts"
import type { Issue, IssueStatus } from "@sma1lboy/rove-daemon/daemon/stores/issues-store.ts"
import { type ReactNode, useEffect, useRef, useState } from "react"
import type { IssueChatStart } from "../../tui-react/workspace/hooks/use-issue-chat"
import { host, hostFn } from "./host"
import { IssueDetailDialog } from "./issue-detail-dialog"
import { KanbanBoard, needsSingleLane } from "./kanban-board"
import { type KanbanBoardEntry, useKanbanBoards } from "./use-kanban-boards"
import { useKanbanCardMenu } from "./use-kanban-card-menu"

const applyBoardAttention = hostFn((h) => h.issues.board.applyBoardAttention)
const buildIssueBoard = hostFn((h) => h.issues.board.buildIssueBoard)
const moveBoardSelection = hostFn((h) => h.issues.board.moveBoardSelection)
const availableEngineIds = hostFn((h) => h.engines.availableEngineIds)
const engineDisplayName = hostFn((h) => h.engines.engineDisplayName)
const errorMessage = hostFn((h) => h.text.errorMessage)
const sidebarProjectLabel = hostFn((h) => h.projects.sidebarProjectLabel)
const taskGroupIn = hostFn((h) => h.tasks.taskGroupIn)
const useNotifications = hostFn((h) => h.notifications.useNotifications)
const useTheme = hostFn((h) => h.theme.useTheme)
const useT = hostFn((h) => h.i18n.useT)
const pageCloseBindings = hostFn((h) => h.keymap.pageCloseBindings)
const useBindings = hostFn((h) => h.keymap.useBindings)
const isNarrowWidth = hostFn((h) => h.layout.isNarrowWidth)
const useCursorFollow = hostFn((h) => h.layout.useCursorFollow)
const useTerminalSize = hostFn((h) => h.layout.useTerminalSize)
const ContextMenu = hostFn((h) => h.ui.ContextMenu)
const useDialog = hostFn((h) => h.dialog.useDialog)
const quickForkDefaultVendor = hostFn((h) => h.engines.quickForkDefaultVendor)

const PAGE_PADDING_CELLS = 2

export function KanbanPage(props: {
  orchestrator: RemoteOrchestrator | null
  onClose: () => void
  focused?: boolean
  onStartChat: (request: IssueChatStart) => Promise<void>
  onOpenTask: (taskId: string) => void
  engineStates?: ReadonlyMap<string, TaskEngineState>
  focusTask?: { readonly id: string; readonly repo: string }
}): ReactNode {
  const { theme } = useTheme()
  const t = useT()
  const dialog = useDialog()
  const notif = useNotifications()
  function notifyError(message: string): void {
    notif.notify({ kind: "error", taskId: "", tabId: "", title: message })
  }
  const dims = useTerminalSize()
  const narrow = isNarrowWidth(dims.width)
  const pageRef = useRef<BoxRenderable | null>(null)
  const [pageCells, setPageCells] = useState<number | null>(null)
  const singleLane = needsSingleLane(pageCells === null ? null : pageCells - PAGE_PADDING_CELLS) ?? narrow

  const [engines, setEngines] = useState<readonly VendorId[]>([])
  useEffect(() => {
    let disposed = false
    void availableEngineIds().then((ids) => {
      if (!disposed) setEngines(ids)
    })
    return () => {
      disposed = true
    }
  }, [])
  const { boards, activeRepo, setActiveRepo, selectedId, setSelectedId, reload } = useKanbanBoards({
    orchestrator: props.orchestrator,
    focusTask: props.focusTask,
  })

  const boardList = boards ?? []
  const activeIndex = Math.max(
    0,
    boardList.findIndex((board) => board.repoRoot === activeRepo),
  )
  const activeBoard: KanbanBoardEntry | undefined = boardList[activeIndex]
  const repoRoots = boardList.map((board) => board.repoRoot)
  const readErrorKey = boardList
    .filter((board) => board.readError)
    .map((board) => `${board.repoRoot}\u0000${board.readError}`)
    .join("\n")
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the error SET — notifyError/boardList are new every render and would re-toast on every frame.
  useEffect(() => {
    for (const board of boardList) {
      if (!board.readError) continue
      notifyError(
        t("kanban.readFailedToast", {
          repo: sidebarProjectLabel(board.repoRoot, repoRoots),
          error: board.readError,
        }),
      )
    }
  }, [readErrorKey])
  const knownTasks = props.orchestrator?.listTasks() ?? []
  const knownTaskIds = new Set<string>(knownTasks.map((task) => task.id))
  const taskGroupOf = (taskId: string): TaskGroup | undefined => {
    const task = knownTasks.find((candidate) => candidate.id === taskId)
    return task ? taskGroupIn(task, props.engineStates?.get(taskId)) : undefined
  }
  const { columns, attentionCount } = applyBoardAttention(
    activeBoard
      ? buildIssueBoard(activeBoard.issues, knownTaskIds.size === 0 ? undefined : (taskId) => knownTaskIds.has(taskId))
      : [],
    (taskId) => taskGroupOf(taskId) === "waiting-on-you",
  )

  const follow = useCursorFollow(selectedId)

  const cardMenu = useKanbanCardMenu({
    onSelect: setSelectedId,
    setStatus: (issue: Issue, status: IssueStatus) => {
      const repoRoot = activeBoard?.repoRoot
      if (!repoRoot) return
      void props.orchestrator
        ?.mutateIssue(repoRoot, { type: "setStatus", id: issue.id, status })
        .catch((err: unknown) => {
          console.error("[rove kanban] issue status change failed:", err)
          notifyError(t("kanban.statusFailed", { id: String(issue.id), error: errorMessage(err) }))
        })
        .finally(() => reload())
    },
  })

  function cycleProject(delta: number): void {
    if (boardList.length === 0) return
    const next = (activeIndex + delta + boardList.length) % boardList.length
    setActiveRepo(boardList[next]?.repoRoot ?? null)
    setSelectedId(null)
  }

  function moveCursor(dir: "up" | "down" | "left" | "right"): void {
    const next = moveBoardSelection(columns, selectedId, dir)
    if (next != null) setSelectedId(next)
  }

  function moveOrCycle(dir: "left" | "right"): void {
    if (columns.some((column) => column.issues.length > 0)) moveCursor(dir)
    else cycleProject(dir === "left" ? -1 : 1)
  }

  function openDetail(issue: Issue): void {
    const board = activeBoard
    if (!board) return
    setSelectedId(issue.id)
    const draftKey = `story/${board.repoRoot}#${issue.id}`
    void IssueDetailDialog.show(dialog, {
      issue,
      draftKey,
      engines,
      defaultVendor: quickForkDefaultVendor(engines),
      engineLabel: engineDisplayName,
      orchestrator: props.orchestrator,
    }).then(async (outcome) => {
      if (!outcome) return
      const sent = host().drafts.sentDraft(draftKey)
      const patch: { title?: string; body?: string } = {}
      if (outcome.title !== issue.title) patch.title = outcome.title
      if (outcome.body !== issue.body) patch.body = outcome.body
      if (patch.title !== undefined || patch.body !== undefined) {
        await props.orchestrator
          ?.mutateIssue(board.repoRoot, { type: "update", id: issue.id, ...patch })
          .then(sent)
          .catch((err: unknown) => {
            console.error("[rove kanban] issue update failed:", err)
            notifyError(t("kanban.updateFailed", { id: String(issue.id), error: errorMessage(err) }))
          })
        reload()
      }
      if (outcome.kind !== "create" && outcome.status !== issue.status) {
        await props.orchestrator
          ?.mutateIssue(board.repoRoot, { type: "setStatus", id: issue.id, status: outcome.status })
          .catch((err: unknown) => {
            console.error("[rove kanban] issue status change failed:", err)
            notifyError(t("kanban.statusFailed", { id: String(issue.id), error: errorMessage(err) }))
          })
        reload()
      }
      if (outcome.kind === "open") {
        props.onOpenTask(outcome.taskId)
        return
      }
      if (outcome.kind === "unlink") {
        await props.orchestrator
          ?.mutateIssue(board.repoRoot, { type: "unlink", id: issue.id })
          .catch((err: unknown) => {
            console.error("[rove kanban] issue unlink failed:", err)
            notifyError(t("kanban.unlinkFailed", { id: String(issue.id), error: errorMessage(err) }))
          })
        reload()
        return
      }
      if (outcome.kind !== "start") return
      void props.onStartChat({
        repoRoot: board.repoRoot,
        issue: { ...issue, ...patch },
        vendor: outcome.vendor,
        placement: outcome.placement,
        jump: outcome.jump,
      })
    })
  }

  function openIntake(): void {
    const board = activeBoard
    if (!board) return
    const blank: Issue = {
      id: board.nextId,
      title: "",
      status: "open",
      created: new Date().toISOString().slice(0, 10),
      body: "",
    }
    const draftKey = `story/${board.repoRoot}#new`
    void IssueDetailDialog.show(dialog, {
      issue: blank,
      draftKey,
      mode: "create",
      engines,
      defaultVendor: quickForkDefaultVendor(engines),
      engineLabel: engineDisplayName,
    }).then(async (outcome) => {
      if (!outcome || outcome.kind !== "create") return
      const orch = props.orchestrator
      if (!orch) return
      const sent = host().drafts.sentDraft(draftKey)
      try {
        const state = await orch.mutateIssue(board.repoRoot, {
          type: "create",
          title: outcome.title,
          body: outcome.body,
        })
        sent()
        reload()
        if (!outcome.start) return
        const created =
          state.issues.find((entry) => entry.id === board.nextId) ??
          state.issues.reduce<Issue | null>((max, entry) => (max && max.id > entry.id ? max : entry), null)
        if (!created) return
        void props.onStartChat({
          repoRoot: board.repoRoot,
          issue: created,
          vendor: outcome.start.vendor,
          placement: outcome.start.placement,
          jump: outcome.start.jump,
        })
      } catch (err) {
        console.error("[rove kanban] issue create failed:", err)
        notifyError(t("kanban.createFailed", { error: errorMessage(err) }))
      }
    })
  }

  function requestDelete(): void {
    const board = activeBoard
    const issue = board?.issues.find((entry) => entry.id === selectedId)
    if (!board || !issue) return
    void host()
      .dialog.DialogConfirm.show(
        dialog,
        t("kanban.confirmDelete.title", { id: String(issue.id) }),
        t("kanban.confirmDelete.body", { title: issue.title }),
        undefined,
        undefined,
        { danger: true },
      )
      .then((confirmed) => {
        if (!confirmed) return
        void props.orchestrator
          ?.mutateIssue(board.repoRoot, { type: "delete", id: issue.id })
          .then(() => {
            setSelectedId(null)
            reload()
          })
          .catch((err: unknown) => {
            console.error("[rove kanban] issue delete failed:", err)
            notifyError(t("kanban.deleteFailed", { id: String(issue.id), error: errorMessage(err) }))
          })
      })
  }

  useBindings(() => ({
    enabled: dialog.stack.length === 0 && props.focused !== false && !cardMenu.open,
    bindings: [
      ...pageCloseBindings(props.onClose),
      { key: "r", cmd: () => reload() },
      { key: "tab", cmd: () => cycleProject(1) },
      { key: "up", cmd: () => moveCursor("up") },
      { key: "down", cmd: () => moveCursor("down") },
      { key: "right", cmd: () => moveOrCycle("right") },
      { key: "left", cmd: () => moveOrCycle("left") },
      { key: "l", cmd: () => moveOrCycle("right") },
      { key: "h", cmd: () => moveOrCycle("left") },
      {
        key: "return",
        cmd: () => {
          const issue = activeBoard?.issues.find((entry) => entry.id === selectedId)
          if (issue) openDetail(issue)
        },
      },
      { key: "n", cmd: () => openIntake() },
      { key: "d", cmd: () => requestDelete() },
    ],
  }))

  function projectSelector(active: KanbanBoardEntry): ReactNode {
    return (
      <box flexDirection="row" justifyContent="space-between" paddingTop={1} flexShrink={0}>
        <box flexDirection="row" onMouseUp={() => cycleProject(1)}>
          <text fg={theme.primary} attributes={TextAttributes.BOLD} wrapMode="none" flexShrink={0}>
            {sidebarProjectLabel(active.repoRoot, repoRoots)}
          </text>
          {boardList.length > 1 ? (
            <text fg={theme.textMuted} wrapMode="none" flexShrink={0}>
              {" "}
              {activeIndex + 1}/{boardList.length}
            </text>
          ) : null}
          {singleLane ? null : (
            <text fg={theme.textMuted} wrapMode="none" flexShrink={1}>
              {"  "}
              {active.repoRoot}
            </text>
          )}
        </box>
        {active.issues.length === 0 && !active.readError ? (
          <text fg={theme.textMuted} wrapMode="none" flexShrink={1}>
            {t("kanban.empty")}
          </text>
        ) : null}
      </box>
    )
  }

  const loading = boards === null

  return (
    <box
      ref={(r: BoxRenderable | null) => {
        pageRef.current = r
      }}
      onSizeChange={() => setPageCells(pageRef.current?.width ?? null)}
      flexGrow={1}
      backgroundColor={theme.background}
      paddingTop={1}
      paddingBottom={1}
      paddingLeft={1}
      paddingRight={1}
    >
      <box flexDirection="row" justifyContent="space-between" gap={2} flexShrink={0}>
        <text attributes={TextAttributes.BOLD} fg={theme.text} wrapMode="none" flexShrink={0}>
          {t("kanban.title")}
        </text>
        <text fg={theme.textMuted} wrapMode="none" flexShrink={1}>
          {t("kanban.hint")}
        </text>
      </box>
      {loading ? (
        <text fg={theme.textMuted}>{t("kanban.loading")}</text>
      ) : boardList.length === 0 || !activeBoard ? (
        <text fg={theme.textMuted}>{t("kanban.noRepos")}</text>
      ) : (
        <>
          {projectSelector(activeBoard)}
          {activeBoard.readError ? (
            <text fg={theme.error} wrapMode="none">
              {t("kanban.readFailed", { error: activeBoard.readError })}
            </text>
          ) : (
            <KanbanBoard
              columns={columns}
              attentionCount={attentionCount}
              selectedId={selectedId}
              singleLane={singleLane}
              taskGroupOf={taskGroupOf}
              follow={follow}
              onSelect={setSelectedId}
              onOpen={openDetail}
              onCardContextMenu={cardMenu.openForCard}
            />
          )}
        </>
      )}
      {cardMenu.open ? (
        <ContextMenu
          entries={cardMenu.entries}
          cursor={cardMenu.cursor}
          x={cardMenu.x}
          y={cardMenu.y}
          dims={dims}
          onPick={cardMenu.pick}
        />
      ) : null}
    </box>
  )
}
