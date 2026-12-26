import { TextAttributes } from "@opentui/core"
import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
/** @jsxImportSource @opentui/react */
import { runsBot } from "@sma1lboy/rove-daemon/daemon/contracts/bot-rows.ts"
import type { WorkItem } from "@sma1lboy/rove-daemon/daemon/stores/work-items.ts"
import { type ReactNode, useEffect, useState } from "react"
import { hostFn } from "./host"

const samePath = hostFn((h) => h.paths.samePath)
const errorMessage = hostFn((h) => h.text.errorMessage)
const sharedRelativeAge = hostFn((h) => h.text.relativeAge)
const clampCursor = hostFn((h) => h.text.clampCursor)
const sidebarProjectLabel = hostFn((h) => h.projects.sidebarProjectLabel)
const useNotifications = hostFn((h) => h.notifications.useNotifications)
const useTheme = hostFn((h) => h.theme.useTheme)
const useT = hostFn((h) => h.i18n.useT)
const pageCloseBindings = hostFn((h) => h.keymap.pageCloseBindings)
const useBindings = hostFn((h) => h.keymap.useBindings)
const useCursorFollow = hostFn((h) => h.layout.useCursorFollow)
const resolveRowSelectionChrome = hostFn((h) => h.ui.resolveRowSelectionChrome)
const FailureHint = hostFn((h) => h.ui.FailureHint)

function reposOf(orch: RemoteOrchestrator | null): string[] {
  if (!orch) return []
  const seen: string[] = []
  for (const task of orch.listTasks()) {
    if (task.repo && !runsBot(task.connector) && !seen.some((repo) => samePath(repo, task.repo))) seen.push(task.repo)
  }
  return seen
}

function linkedTaskFor(orch: RemoteOrchestrator | null, repo: string, number: number): Task | undefined {
  return orch?.listTasks().find((task) => samePath(task.repo, repo) && task.linkedWorkItem?.number === number)
}

function errorHint(error: string, t: ReturnType<typeof useT>): string {
  const colon = error.indexOf(": ")
  const kind = colon >= 0 ? error.slice(0, colon) : "failed"
  switch (kind) {
    case "no-remote":
      return t("workItems.errorHint.noRemote")
    case "gh-missing":
      return t("workItems.errorHint.ghMissing")
    case "auth":
      return t("workItems.errorHint.auth")
    default:
      return t("workItems.errorHint.fallback", { message: error })
  }
}

function relativeAge(iso: string, now: number): string {
  const at = Date.parse(iso)
  if (!Number.isFinite(at)) return ""
  return sharedRelativeAge(at, now)
}

export function WorkItemsPage(props: {
  orchestrator: RemoteOrchestrator | null
  onClose: () => void
  focused?: boolean
  onOpenTask?: (taskId: string) => void
  focusRepo?: string
}): ReactNode {
  const { theme } = useTheme()
  const t = useT()
  const notif = useNotifications()
  function notifyError(message: string): void {
    notif.notify({ kind: "error", taskId: "", tabId: "", title: message })
  }

  const repos = reposOf(props.orchestrator)
  const [repoIndex, setRepoIndex] = useState(() => {
    const wanted = props.focusRepo ? repos.findIndex((repo) => samePath(repo, props.focusRepo)) : -1
    return wanted >= 0 ? wanted : 0
  })
  const repo = repos[repoIndex]

  const [items, setItems] = useState<readonly WorkItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [reloadTick, setReloadTick] = useState(0)
  const [assignedToMe, setAssignedToMe] = useState(false)
  const [starting, setStarting] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    let disposed = false
    const orch = props.orchestrator
    if (!orch || !repo) {
      setItems([])
      return
    }
    setError(null)
    void orch
      .listWorkItems({
        repo,
        limit: 30,
        ...(assignedToMe ? { assignee: "@me" } : {}),
        ...(reloadTick > 0 ? { refresh: true } : {}),
      })
      .then((result) => {
        if (!disposed) setItems(result.items)
      })
      .catch((err: unknown) => {
        if (disposed) return
        setError(err instanceof Error ? err.message : String(err))
        setItems([])
      })
    return () => {
      disposed = true
    }
  }, [props.orchestrator, repo, assignedToMe, reloadTick])

  const rows = items ?? []
  const [cursor, setCursor] = useState(0)
  useEffect(() => {
    setCursor((c) => clampCursor(c, rows.length))
  }, [rows.length])
  const follow = useCursorFollow(cursor)

  // biome-ignore lint/correctness/useExhaustiveDependencies: repo/filter are TRIGGERS — the body clears state rather than reading them.
  useEffect(() => {
    setNotice(null)
  }, [repo, assignedToMe])

  async function startSelected(): Promise<void> {
    const orch = props.orchestrator
    const item = rows[cursor]
    if (!orch || !item || !repo || starting) return
    const linked = linkedTaskFor(orch, repo, item.number)
    if (linked) {
      setNotice(t("workItems.openingLinked", { title: linked.title }))
      props.onOpenTask?.(linked.id)
      return
    }
    setStarting(true)
    setNotice(t("workItems.starting", { number: item.number }))
    try {
      const result = await orch.startWorkItem({ repo, number: item.number })
      if (result.started) props.onOpenTask?.(result.taskId)
      else setNotice(t("workItems.startedNoEngine", { title: result.title }))
    } catch (err) {
      console.error("[rove work-items] start failed:", err)
      notifyError(t("workItems.startFailed", { number: item.number, error: errorMessage(err) }))
    } finally {
      setStarting(false)
    }
  }

  useBindings(() => ({
    enabled: props.focused !== false,
    bindings: [
      ...pageCloseBindings(props.onClose),
      { key: "j", cmd: () => setCursor((c) => clampCursor(c + 1, rows.length)) },
      { key: "down", cmd: () => setCursor((c) => clampCursor(c + 1, rows.length)) },
      { key: "k", cmd: () => setCursor((c) => clampCursor(c - 1, rows.length)) },
      { key: "up", cmd: () => setCursor((c) => clampCursor(c - 1, rows.length)) },
      { key: "tab", cmd: () => setRepoIndex((i) => (repos.length ? (i + 1) % repos.length : 0)) },
      { key: "a", cmd: () => setAssignedToMe((on) => !on) },
      { key: "r", cmd: () => setReloadTick((tick) => tick + 1) },
      { key: "return", cmd: () => void startSelected() },
    ],
  }))

  const now = Date.now()

  return (
    <box flexDirection="column" flexGrow={1} paddingTop={1} paddingBottom={1} paddingLeft={1} paddingRight={1}>
      <box flexDirection="row" justifyContent="space-between">
        <text attributes={TextAttributes.BOLD} fg={theme.text}>
          {t("workItems.title")}
        </text>
        <text fg={theme.textMuted}>
          {repo ? sidebarProjectLabel(repo, repos) : t("workItems.noRepo")}
          {assignedToMe ? `  ${t("workItems.assignedFilter")}` : ""}
        </text>
      </box>

      {error ? (
        <box flexDirection="column" marginTop={1}>
          <box>
            <text fg={theme.error}>{error}</text>
            <FailureHint />
          </box>
          <box marginTop={1}>
            <text fg={theme.textMuted}>{errorHint(error, t)}</text>
          </box>
        </box>
      ) : items === null ? (
        <text fg={theme.textMuted}>{t("common.loading")}</text>
      ) : rows.length === 0 ? (
        <text fg={theme.textMuted}>{t("workItems.empty")}</text>
      ) : (
        <scrollbox
          ref={follow.scrollRef}
          flexGrow={1}
          flexShrink={1}
          flexBasis={0}
          marginTop={1}
          verticalScrollbarOptions={{ trackOptions: { foregroundColor: "transparent" } }}
        >
          {rows.map((item, index) => {
            const chrome = resolveRowSelectionChrome(theme, { cursor: index === cursor, selected: false })
            const linked = linkedTaskFor(props.orchestrator, repo, item.number)
            return (
              <box
                key={`${item.number}`}
                ref={follow.rowRef(index)}
                flexDirection="column"
                flexShrink={0}
                {...(chrome.backgroundColor ? { backgroundColor: chrome.backgroundColor } : {})}
              >
                <box flexDirection="row" gap={0}>
                  <text fg={chrome.markerColor} wrapMode="none">
                    {chrome.marker}
                  </text>
                  <box flexDirection="row" flexGrow={1} paddingLeft={1} paddingRight={1} gap={1}>
                    <text fg={theme.textMuted} wrapMode="none">
                      {`#${item.number}`}
                    </text>
                    <text
                      fg={theme.text}
                      attributes={index === cursor ? TextAttributes.BOLD : undefined}
                      wrapMode="none"
                      flexGrow={1}
                    >
                      {item.title}
                    </text>
                  </box>
                </box>
                <box flexDirection="row" gap={0}>
                  <text fg={chrome.markerColor} wrapMode="none">
                    {chrome.marker}
                  </text>
                  <box flexDirection="row" flexGrow={1} paddingLeft={2} paddingRight={1} gap={1}>
                    <text fg={theme.textMuted} wrapMode="none" flexGrow={1}>
                      {[item.author, ...item.labels.slice(0, 2)].filter(Boolean).join(" · ")}
                    </text>
                    {linked ? (
                      <text fg={theme.textMuted} wrapMode="none">
                        {t("workItems.linkedChip", { title: linked.title })}
                      </text>
                    ) : null}
                    <text fg={theme.textMuted} wrapMode="none">
                      {relativeAge(item.updatedAt, now)}
                    </text>
                  </box>
                </box>
              </box>
            )
          })}
        </scrollbox>
      )}

      {notice ? (
        <text fg={theme.textMuted} flexShrink={0}>
          {notice}
        </text>
      ) : null}
    </box>
  )
}
