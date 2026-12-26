import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { isNoProjectTask } from "@sma1lboy/rove-client/sidebar/groups.ts"
import {
  buildEventTriggerFromDraft,
  draftTriggerMode,
} from "@sma1lboy/rove-core/automations/automation-composer-core.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { getSavedRepos } from "@sma1lboy/rove-core/state/repos/repos.ts"
import { runsBot } from "@sma1lboy/rove-daemon/daemon/contracts/bot-rows.ts"
import type {
  Automation,
  AutomationRun,
  AutomationRunStatus,
} from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import { useEffect, useState } from "react"
import { sentDraft } from "../../state/drafts"
import { useNotifications } from "../context/notifications"
import { useT } from "../i18n"
import { useDialog } from "../ui/dialog"
import { DialogConfirm } from "../ui/dialog-confirm"
import { AutomationComposer, NEW_ROUTINE_DRAFT } from "./automation-composer-dialog"

const POLL_MS = 5_000

export function useAutomationsList(orchestrator: RemoteOrchestrator | null, reloadTick: number) {
  const [automations, setAutomations] = useState<readonly Automation[] | null>(null)
  const [keepsDaemonAlive, setKeepsDaemonAlive] = useState(false)
  const [lastRunStatus, setLastRunStatus] = useState<Record<string, AutomationRunStatus>>({})
  const [lastFailure, setLastFailure] = useState<Record<string, { readonly at: string; readonly reason: string }>>({})
  const [loadError, setLoadError] = useState<string | null>(null)

  // biome-ignore lint/correctness/useExhaustiveDependencies: reloadTick is a TRIGGER (the body doesn't read it).
  useEffect(() => {
    let disposed = false
    if (!orchestrator) {
      setAutomations([])
      return
    }
    const load = (): void => {
      void orchestrator
        .listAutomations()
        .then((result) => {
          if (disposed) return
          setLoadError(null)
          setAutomations(result.automations)
          setKeepsDaemonAlive(result.keepsDaemonAlive)
          setLastRunStatus(result.lastRunStatus ?? {})
          setLastFailure(result.lastFailure ?? {})
        })
        .catch((err: unknown) => {
          if (disposed) return
          setLoadError(errorMessage(err))
        })
    }
    load()
    const timer = setInterval(load, POLL_MS)
    return () => {
      disposed = true
      clearInterval(timer)
    }
  }, [orchestrator, reloadTick])

  return { automations, keepsDaemonAlive, lastRunStatus, lastFailure, loadError }
}

export function useAutomationRuns(
  orchestrator: RemoteOrchestrator | null,
  selected: Automation | undefined,
  reloadTick: number,
): { readonly runs: readonly AutomationRun[]; readonly runsError: string | null } {
  const [runs, setRuns] = useState<readonly AutomationRun[]>([])
  const [runsError, setRunsError] = useState<string | null>(null)

  // biome-ignore lint/correctness/useExhaustiveDependencies: reloadTick is a TRIGGER (the body doesn't read it).
  useEffect(() => {
    let disposed = false
    setRunsError(null)
    if (!orchestrator || !selected) {
      setRuns([])
      return
    }
    void orchestrator
      .automationRuns(selected.id)
      .then((result) => {
        if (!disposed) setRuns(result.runs)
      })
      .catch((err: unknown) => {
        if (disposed) return
        setRuns([])
        setRunsError(errorMessage(err))
      })
    return () => {
      disposed = true
    }
  }, [orchestrator, selected, reloadTick])

  return { runs, runsError }
}

export function useAutomationActions(args: {
  orchestrator: RemoteOrchestrator | null
  selected: Automation | undefined
  focusRepo?: string
  refetch: () => void
  setNotice: (notice: string | null) => void
}) {
  const { orchestrator: orch, selected, focusRepo, refetch, setNotice } = args
  const dialog = useDialog()
  const t = useT()
  const notif = useNotifications()
  const [busyId, setBusyId] = useState<string | null>(null)
  const notifyError = (message: string): void => {
    notif.notify({ kind: "error", taskId: "", tabId: "", title: message })
  }

  async function toggleEnabled(): Promise<void> {
    if (!orch || !selected || busyId) return
    setBusyId(selected.id)
    try {
      await orch.setAutomationEnabled(selected.id, !selected.enabled)
      refetch()
    } catch (err) {
      console.error("[rove automations] toggle failed:", err)
      notifyError(
        t(selected.enabled ? "automations.disableFailed" : "automations.enableFailed", {
          name: selected.name,
          error: errorMessage(err),
        }),
      )
    } finally {
      setBusyId(null)
    }
  }

  async function runNow(): Promise<void> {
    if (!orch || !selected || busyId) return
    setBusyId(selected.id)
    setNotice(t("automations.running", { name: selected.name }))
    try {
      const result = await orch.runAutomationNow(selected.id)
      setNotice(t("automations.ranWith", { name: selected.name, status: result.status }))
      refetch()
    } catch (err) {
      console.error("[rove automations] run now failed:", err)
      notifyError(t("automations.runFailed", { name: selected.name, error: errorMessage(err) }))
    } finally {
      setBusyId(null)
    }
  }

  async function createAutomation(): Promise<void> {
    if (!orch || busyId) return
    const repos = [
      ...new Set([
        ...getSavedRepos(),
        ...orch
          .listTasks()
          .filter((task) => !isNoProjectTask(task) && !runsBot(task.connector))
          .map((task) => task.repo),
      ]),
    ].filter(Boolean)
    const draft = await AutomationComposer.show(dialog, {
      repos,
      tasks: orch.listTasks().filter((task) => !task.deletion),
      ...(focusRepo ? { defaultRepo: focusRepo } : {}),
    })
    if (!draft) return
    const sent = sentDraft(NEW_ROUTINE_DRAFT)

    setBusyId("new")
    try {
      const mode = draftTriggerMode(draft)
      const payload = {
        ...(draft.repo === null ? {} : { repo: draft.repo }),
        name: draft.name,
        prompt: draft.prompt,
        ...(mode === "event"
          ? { eventTriggers: [buildEventTriggerFromDraft(draft.eventKind ?? "ci_failed", draft.eventFilter)] }
          : { schedule: draft.schedule }),
        ...(draft.target ? { target: draft.target } : {}),
      }
      await orch.createAutomation(payload)
      sent()
      refetch()
    } catch (err) {
      console.error("[rove automations] create failed:", err)
      notifyError(t("automations.createFailed", { error: errorMessage(err) }))
    } finally {
      setBusyId(null)
    }
  }

  async function requestDelete(): Promise<void> {
    if (!orch || !selected || busyId) return
    const ok = await DialogConfirm.show(
      dialog,
      t("automations.deleteTitle"),
      t("automations.deleteBody", { name: selected.name }),
      t("common.cancel"),
      t("automations.deleteButton"),
      { danger: true },
    )
    if (ok !== true) return
    setBusyId(selected.id)
    try {
      await orch.deleteAutomation(selected.id)
      refetch()
    } catch (err) {
      console.error("[rove automations] delete failed:", err)
      notifyError(t("automations.deleteFailed", { name: selected.name, error: errorMessage(err) }))
    } finally {
      setBusyId(null)
    }
  }

  return { busyId, toggleEnabled, runNow, createAutomation, requestDelete }
}
