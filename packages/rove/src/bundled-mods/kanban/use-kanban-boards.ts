import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { runsBot } from "@sma1lboy/rove-daemon/daemon/contracts/bot-rows.ts"
import type { RepoIssues } from "@sma1lboy/rove-daemon/daemon/stores/issues-store.ts"
import { useEffect, useState } from "react"
import { hostFn } from "./host"

const pathIdentity = hostFn((h) => h.paths.pathIdentity)
const samePath = hostFn((h) => h.paths.samePath)
const errorMessage = hostFn((h) => h.text.errorMessage)
const isRemoteRepoKey = hostFn((h) => h.projects.isRemoteRepoKey)
const getSavedRepos = hostFn((h) => h.projects.getSavedRepos)

const POLL_MS = 5_000

export interface KanbanBoardEntry extends RepoIssues {
  readonly readError?: string
}

export interface KanbanBoards {
  readonly boards: readonly KanbanBoardEntry[] | null
  readonly activeRepo: string | null
  readonly setActiveRepo: (next: string | null) => void
  readonly selectedId: number | null
  readonly setSelectedId: (next: number | null | ((prev: number | null) => number | null)) => void
  readonly reload: () => void
}

export function useKanbanBoards(args: {
  readonly orchestrator: Pick<
    RemoteOrchestrator,
    "listTasks" | "listIssueRepos" | "listIssues" | "activeTaskSignal"
  > | null
  readonly focusTask?: { readonly id: string; readonly repo: string }
}): KanbanBoards {
  const [boards, setBoards] = useState<readonly KanbanBoardEntry[] | null>(null)
  const [reloadTick, setReloadTick] = useState(0)
  const [activeRepo, setActiveRepo] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<number | null>(null)

  const { orchestrator, focusTask } = args
  // biome-ignore lint/correctness/useExhaustiveDependencies: reloadTick is a TRIGGER (the effect body doesn't read it) — the WorktreesPage refetch guard.
  useEffect(() => {
    let disposed = false
    if (!orchestrator) {
      setBoards([])
      return
    }
    const local = [
      ...getSavedRepos(),
      ...orchestrator.listTasks().flatMap((task) => (runsBot(task.connector) ? [] : [task.repo])),
    ]
    void orchestrator
      .listIssueRepos()
      .catch((): readonly string[] => [])
      .then((stored) => {
        const seen = new Set<string>()
        const repos = [...local, ...stored].filter((repo) => {
          if (!repo || isRemoteRepoKey(repo)) return false
          const key = pathIdentity(repo.replace(/^\/private\//, "/"))
          if (seen.has(key)) return false
          seen.add(key)
          return true
        })
        return Promise.all(
          repos.map((repo) =>
            orchestrator.listIssues(repo).catch(
              (err: unknown): KanbanBoardEntry => ({
                repoRoot: repo,
                exists: false,
                nextId: 1,
                issues: [],
                skipped: 0,
                readError: errorMessage(err),
              }),
            ),
          ),
        )
      })
      .then((results) => {
        if (disposed) return
        const next = [...results]
        next.sort((a, b) => a.repoRoot.localeCompare(b.repoRoot))
        setBoards(next)
        const activeId = orchestrator.activeTaskSignal().get()
        const targetRepo = focusTask?.repo ?? orchestrator.listTasks().find((task) => task.id === activeId)?.repo
        const initialBoard = targetRepo
          ? next.find((board) =>
              samePath(board.repoRoot.replace(/^\/private\//, "/"), targetRepo.replace(/^\/private\//, "/")),
            )
          : undefined
        setActiveRepo((prev) => prev ?? initialBoard?.repoRoot ?? null)
        const focusId = focusTask?.id
        const linked = focusId ? initialBoard?.issues.find((issue) => issue.taskId === focusId) : undefined
        if (linked) setSelectedId((prev) => prev ?? linked.id)
      })
    const timer = setInterval(() => setReloadTick((tick) => tick + 1), POLL_MS)
    return () => {
      disposed = true
      clearInterval(timer)
    }
  }, [orchestrator, reloadTick, focusTask])

  return {
    boards,
    activeRepo,
    setActiveRepo,
    selectedId,
    setSelectedId,
    reload: () => setReloadTick((tick) => tick + 1),
  }
}
