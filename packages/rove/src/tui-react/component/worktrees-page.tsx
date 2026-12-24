/** @jsxImportSource @opentui/react */

import { TextAttributes } from "@opentui/core"
import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { intlLocale } from "@sma1lboy/rove-core/i18n/index.ts"
import { tildify } from "@sma1lboy/rove-core/lib/node/path-home.ts"
import { relativeAgo } from "@sma1lboy/rove-core/lib/pure/display/relative-time.ts"
import { dirtyRefusalReason } from "@sma1lboy/rove-core/orchestrator/errors.ts"
import type { WorktreeAuditRow, WorktreeProject } from "@sma1lboy/rove-core/types/worktree.ts"
import { samePath } from "@sma1lboy/rove-daemon/path-identity.ts"
import { type ReactNode, useEffect, useState } from "react"
import { clampCursor } from "../../tui/component/new-task-dialog/state"
import { useNotifications } from "../context/notifications"
import { useTheme } from "../context/theme"
import { useT } from "../i18n"
import { pageCloseBindings, useBindings } from "../lib/keymap"
import { useCursorFollow } from "../lib/use-cursor-follow"
import { useDialog } from "../ui/dialog"
import { DialogConfirm } from "../ui/dialog-confirm"
import { resolveRowSelectionChrome } from "../ui/row-selection-chrome"
import { landTaskAction } from "../workspace/actions/land-task-action"

function flattenRows(projects: readonly WorktreeProject[]): readonly WorktreeAuditRow[] {
  return projects.flatMap((p) => p.worktrees)
}

function taskIdForPath(orch: RemoteOrchestrator, wtPath: string): string | undefined {
  const norm = (p: string): string => p.replace(/^\/private\//, "/")
  return orch.listTasks().find((task) => task.worktreePath && samePath(norm(task.worktreePath), norm(wtPath)))?.id
}

export function WorktreesPage(props: { orchestrator: RemoteOrchestrator | null; onClose: () => void }): ReactNode {
  const { theme } = useTheme()
  const dialog = useDialog()
  const t = useT()
  const notif = useNotifications()

  function notifyError(message: string): void {
    notif.notify({ kind: "error", taskId: "", tabId: "", title: message })
  }
  function notifyNeedsInput(message: string): void {
    notif.notify({ kind: "needs_input", taskId: "", tabId: "", title: message })
  }
  function notifyInfo(message: string): void {
    notif.notify({ kind: "done", taskId: "", tabId: "", title: message })
  }

  const [projects, setProjects] = useState<readonly WorktreeProject[] | null>(null)
  const [reloadTick, setReloadTick] = useState(0)
  const refetch = (): void => setReloadTick((tick) => tick + 1)

  // biome-ignore lint/correctness/useExhaustiveDependencies: reloadTick is a TRIGGER — the effect body doesn't read it.
  useEffect(() => {
    let disposed = false
    let fullLanded = false

    const orch = props.orchestrator
    if (!orch) {
      setProjects([])
      return
    }
    void orch
      .listWorktrees({ network: false })
      .then((rows) => {
        if (!disposed && !fullLanded) setProjects(rows)
      })
      .catch(() => {})
    void orch
      .listWorktrees()
      .then((rows) => {
        fullLanded = true
        if (disposed) return
        setProjects(rows)
        const live = new Set(flattenRows(rows).map((r) => r.path))
        setRemovingPaths((paths) => paths.filter((p) => live.has(p)))
      })
      .catch((err: unknown) => {
        if (disposed || fullLanded) return
        setLoadError(err instanceof Error ? err.message : String(err))
      })
    return () => {
      disposed = true
    }
  }, [props.orchestrator, reloadTick])

  const [removingPaths, setRemovingPaths] = useState<readonly string[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)
  const visibleProjects = (projects ?? []).map((p) => ({
    ...p,
    worktrees: p.worktrees.filter((w) => !removingPaths.includes(w.path)),
  }))
  const flatRows = flattenRows(visibleProjects)

  const [cursor, setCursor] = useState(0)
  useEffect(() => {
    setCursor((c) => clampCursor(c, flatRows.length))
  }, [flatRows.length])
  const follow = useCursorFollow(cursor)

  const [busyPath, setBusyPath] = useState<string | null>(null)

  async function deleteInBackground(row: WorktreeAuditRow, force: boolean): Promise<void> {
    const orch = props.orchestrator
    if (!orch) return
    setRemovingPaths((paths) => [...paths, row.path])
    try {
      const residue = await orch.removeWorktree(row.path, force)
      if (residue) notifyNeedsInput(t("worktrees.delete.residue", { path: residue.path, reason: residue.reason }))
      refetch()
    } catch (err) {
      setRemovingPaths((paths) => paths.filter((p) => p !== row.path))
      const reason = force ? null : dirtyRefusalReason(err)
      if (reason !== null) {
        const confirmed = await DialogConfirm.show(
          dialog,
          t("worktrees.delete.forceTitle"),
          `${t("worktrees.delete.forceBody", { branch: row.branch || row.path })}\n\n${t("worktrees.delete.forceReason", { reason })}`,
          t("common.cancel"),
          t("worktrees.delete.button"),
          { danger: true },
        )
        if (confirmed === true) await deleteInBackground(row, true)
        return
      }
      notifyError(t("worktrees.delete.failed", { error: String(err) }))
      console.error("[rove worktrees] delete failed:", err)
    }
  }

  async function requestDelete(row: WorktreeAuditRow): Promise<void> {
    if (!props.orchestrator || busyPath || removingPaths.includes(row.path)) return
    const ok = await DialogConfirm.show(
      dialog,
      t("worktrees.delete.confirmTitle"),
      t("worktrees.delete.confirmBody", { branch: row.branch || row.path }),
      t("common.cancel"),
      t("worktrees.delete.button"),
      { danger: true },
    )
    if (ok !== true) return
    void deleteInBackground(row, false)
  }

  async function requestLand(row: WorktreeAuditRow): Promise<void> {
    const orch = props.orchestrator
    if (!orch || busyPath) return
    const taskId = taskIdForPath(orch, row.path)
    if (!taskId) {
      notifyError(t("worktrees.land.noTask"))
      console.error("[rove worktrees] land refused: no tracked task for", row.path)
      return
    }
    setBusyPath(row.path)
    try {
      await landTaskAction(
        {
          orchestrator: orch,
          confirm: (body) =>
            DialogConfirm.show(
              dialog,
              t("worktrees.land.confirmTitle"),
              body,
              t("common.cancel"),
              t("worktrees.land.button"),
            ).then((ok) => ok === true),
          notifyInfo,
          notifyNeedsInput,
          notifyError,
          t,
          callerCwd: process.cwd(),
        },
        taskId,
        row.branch || row.path,
      )
      refetch()
    } finally {
      setBusyPath(null)
    }
  }

  useBindings(() => ({
    enabled: dialog.stack.length === 0,
    bindings: [
      ...pageCloseBindings(props.onClose),
      { key: "up", cmd: () => setCursor((c) => clampCursor(c - 1, flatRows.length)) },
      { key: "k", cmd: () => setCursor((c) => clampCursor(c - 1, flatRows.length)) },
      { key: "down", cmd: () => setCursor((c) => clampCursor(c + 1, flatRows.length)) },
      { key: "j", cmd: () => setCursor((c) => clampCursor(c + 1, flatRows.length)) },
      {
        key: "d",
        cmd: () => {
          const row = flatRows[cursor]
          if (row) void requestDelete(row)
        },
      },
      {
        key: "l",
        cmd: () => {
          const row = flatRows[cursor]
          if (row) void requestLand(row)
        },
      },
    ],
  }))

  function remoteBadge(status: boolean | null): ReactNode {
    if (status === true) return <text fg={theme.success}> {t("worktrees.badge.remoteOn")}</text>
    if (status === false) return <text fg={theme.warning}> {t("worktrees.badge.remoteOff")}</text>
    return <text fg={theme.textMuted}> {t("worktrees.badge.remoteUnknown")}</text>
  }

  function verdictBadge(row: WorktreeAuditRow): ReactNode {
    if (row.verdictReason === "dirty" || row.verdictReason === "fresh") return null
    const fg = row.verdict === "merged" ? theme.success : row.verdict === "stale" ? theme.warning : theme.accent
    return <text fg={fg}> {t(`worktrees.verdict.${row.verdictReason}`)}</text>
  }

  const loading = projects === null && loadError === null
  let rowBase = 0

  return (
    <scrollbox
      ref={follow.scrollRef}
      flexGrow={1}
      backgroundColor={theme.background}
      paddingTop={1}
      paddingLeft={1}
      paddingRight={1}
      paddingBottom={1}
      verticalScrollbarOptions={{ trackOptions: { foregroundColor: "transparent" } }}
    >
      <box flexDirection="row" justifyContent="space-between">
        <text attributes={TextAttributes.BOLD} fg={theme.text}>
          {t("worktrees.title")}
        </text>
      </box>

      {loading ? (
        <text fg={theme.textMuted}>{t("worktrees.loading")}</text>
      ) : loadError !== null && projects === null ? (
        <text fg={theme.textMuted}>{t("worktrees.loadFailed", { message: loadError })}</text>
      ) : visibleProjects.length === 0 ? (
        <text fg={theme.textMuted}>{t("worktrees.noProjects")}</text>
      ) : (
        visibleProjects.map((project) => {
          const base = rowBase
          rowBase += project.worktrees.length
          return (
            <box key={project.repo} gap={0} paddingTop={1}>
              <text fg={theme.textMuted} wrapMode="none">
                {tildify(project.repo)}
              </text>
              {project.worktrees.length === 0 ? (
                <text fg={theme.textMuted} wrapMode="none">
                  {t("worktrees.noWorktrees")}
                </text>
              ) : (
                project.worktrees.map((row, i) => {
                  const absoluteIndex = base + i
                  const isCursor = absoluteIndex === cursor
                  const chrome = resolveRowSelectionChrome(theme, { cursor: isCursor })
                  return (
                    <box
                      key={row.path}
                      ref={follow.rowRef(absoluteIndex)}
                      gap={0}
                      backgroundColor={chrome.backgroundColor}
                      onMouseUp={() => setCursor(absoluteIndex)}
                    >
                      <box flexDirection="row">
                        <text fg={chrome.markerColor} wrapMode="none">
                          {chrome.marker}
                        </text>
                        <text fg={theme.text} attributes={isCursor ? TextAttributes.BOLD : undefined} wrapMode="none">
                          {` ${row.branch || t("worktrees.row.detached")}`}
                        </text>
                        {row.roveManaged ? <text fg={theme.textMuted}> {t("worktrees.badge.roveManaged")}</text> : null}
                        {row.dirty === true ? <text fg={theme.warning}> {t("worktrees.badge.dirty")}</text> : null}
                        {row.dirty === null ? (
                          <text fg={theme.textMuted}> {t("worktrees.badge.dirtyUnknown")}</text>
                        ) : null}
                        {remoteBadge(row.branchOnRemote)}
                        {verdictBadge(row)}
                        {busyPath === row.path ? <text fg={theme.textMuted}> …</text> : null}
                      </box>
                      <box flexDirection="row">
                        <text fg={chrome.markerColor} wrapMode="none">
                          {chrome.marker}
                        </text>
                        <box
                          flexDirection="row"
                          justifyContent="space-between"
                          flexGrow={1}
                          flexShrink={1}
                          gap={2}
                          paddingLeft={1}
                        >
                          <text fg={theme.textMuted} wrapMode="none" truncate flexShrink={1}>
                            {tildify(row.path)}
                          </text>
                          {row.createdAtMs > 0 ? (
                            <text fg={theme.textMuted} wrapMode="none" flexShrink={0}>
                              {t("worktrees.row.created", { ago: relativeAgo(row.createdAtMs, intlLocale()) })}
                            </text>
                          ) : null}
                        </box>
                      </box>
                    </box>
                  )
                })
              )}
            </box>
          )
        })
      )}
    </scrollbox>
  )
}
