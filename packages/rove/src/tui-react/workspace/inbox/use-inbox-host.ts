import type { AttentionInboxItem, RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { gateDeliveryText, gateWaitRetries } from "@sma1lboy/rove-client/lib/inbox.ts"
import { t } from "@sma1lboy/rove-core/i18n/index.ts"
import { userFacingErrorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { isRoutineInboxState } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { useCallback, useEffect, useMemo, useRef } from "react"
import { sentDraft } from "../../../state/drafts"
import { GateDecisionDialog, gateDraftKey } from "../../component/gate-decision-dialog"
import type { KVContext } from "../../context/kv"
import { useAccessor } from "../../lib/use-accessor"
import { useLatest } from "../../lib/use-latest"
import type { DialogContext } from "../../ui/dialog"
import { DialogChoice } from "../../ui/dialog-choice"
import { activeTabIdFor, requestTabActivation, tabsRevision, taskTabExists } from "../tabs/terminal-tabs-shared"
import { AttentionInboxDialog } from "./AttentionInboxPane"
import {
  attentionInboxCounts,
  attentionInboxKey,
  isAttentionInboxItemAvailable,
  partitionAttentionInboxAvailability,
  visitResolvedEpisodes,
} from "./attention-inbox-core"
import { requestInboxItemOpen, updateEpisode } from "./inbox-open-action"
import { notifyInboxRpcFailure } from "./inbox-rpc-errors"
import { writeInboxVisit } from "./inbox-visits"

function episodeKey(item: AttentionInboxItem): string {
  return `${attentionInboxKey(item)}\0${item.at}`
}

function episodeSignature(items: readonly AttentionInboxItem[]): string {
  return items.map(episodeKey).sort().join("\n")
}

type InboxHostArgs = {
  orchestrator: RemoteOrchestrator
  items: readonly AttentionInboxItem[]
  tasks: readonly Task[]
  kv: KVContext
  dialog: DialogContext
  selectedId: string | null
  selectTask: (taskId: string) => void
  openAutomations: () => void
  focusWorkspace: () => void
  notifyError: (message: string) => void
  notifyInfo: (message: string) => void
}

function openInboxItemAction(args: InboxHostArgs, item: AttentionInboxItem, knownAvailable?: boolean): void {
  const orch = args.orchestrator
  if (isRoutineInboxState(item.state)) {
    notifyInboxRpcFailure(updateEpisode(item, orch, "read"), "mark read", args.notifyError)
    if (args.dialog.stack.length > 0) args.dialog.clear({ refocus: false })
    args.openAutomations()
    return
  }

  const gate = item.state === "decision_needed" ? item.detail?.gate : undefined
  if (gate && !gate.undelivered && item.taskId !== null) {
    notifyInboxRpcFailure(updateEpisode(item, orch, "read"), "mark read", args.notifyError)
    const taskTitle = orch.getTask(item.taskId)?.title ?? item.taskId
    void GateDecisionDialog.show(args.dialog, { gate, taskTitle }).then((answer) => {
      if (!answer) return
      const sent = sentDraft(gateDraftKey(gate.id))
      if (answer.skip) {
        orch
          .skipGate(gate.id)
          .then(sent)
          .catch((err) => args.notifyError(t("gates.toast.skipFailed", { error: userFacingErrorMessage(err) })))
        return
      }
      orch
        .answerGate(gate.id, answer)
        .then(() => {
          sent()
          args.notifyInfo(t("workspace.inbox.delivery.saved"))
        })
        .catch((err) => args.notifyError(t("gates.toast.answerFailed", { error: userFacingErrorMessage(err) })))
    })
    return
  }

  const taskId = item.taskId
  if (taskId === null) return
  const task = orch.getTask(taskId)
  const available =
    knownAvailable ?? isAttentionInboxItemAvailable(item, task, (tabId) => taskTabExists(args.kv, taskId, tabId))

  if (!requestInboxItemOpen(item, available, orch, args.notifyError)) return
  const open = () => {
    if (args.dialog.stack.length > 0) args.dialog.clear({ refocus: false })
    args.selectTask(taskId)
    if (item.tabId) requestTabActivation(taskId, item.tabId, item.detail?.pane)
    args.focusWorkspace()
  }
  if (!gate?.undelivered || gate.sending || gateWaitRetries(gate.wait)) {
    open()
    return
  }
  void DialogChoice.show(args.dialog, {
    title: gate.question,
    message: gateDeliveryText(gate, (key, params) => t(`workspace.${key}`, params)),
    options: [
      { value: "open", label: t("workspace.inbox.delivery.open") },
      { value: "resend", label: t("workspace.inbox.delivery.resend") },
    ],
  }).then((choice) => {
    if (choice === "open") open()
    if (choice !== "resend") return
    void orch
      .resendGate(gate.id)
      .then(() => args.notifyInfo(t("workspace.inbox.delivery.retry")))
      .catch((err) => args.notifyError(t("gates.toast.answerFailed", { error: userFacingErrorMessage(err) })))
  })
}

export function useInboxHost(args: InboxHostArgs) {
  const { orchestrator: orch } = args
  const tabsRev = useAccessor(tabsRevision)
  const { availableItems } = useMemo(() => {
    void tabsRev
    return partitionAttentionInboxAvailability(args.items, args.tasks, (taskId, tabId) =>
      taskTabExists(args.kv, taskId, tabId),
    )
  }, [args.items, args.tasks, args.kv, tabsRev])
  const counts = attentionInboxCounts(availableItems)
  const notifyErrorRef = useLatest(args.notifyError)

  const openItem = (item: AttentionInboxItem, knownAvailable?: boolean): void =>
    openInboxItemAction(args, item, knownAvailable)

  function openTask(taskId: string, tabId: string | null): void {
    if (args.dialog.stack.length > 0) args.dialog.clear({ refocus: false })
    args.selectTask(taskId)
    if (tabId) requestTabActivation(taskId, tabId)
    args.focusWorkspace()
  }

  function show(): void {
    AttentionInboxDialog.show(args.dialog, {
      orchestrator: orch,
      selectedId: args.selectedId,
      onOpen: openItem,
      onOpenTask: openTask,
      onDelete: (item) => notifyInboxRpcFailure(updateEpisode(item, orch, "handle"), "dismiss", args.notifyError),
      onLater: (item) =>
        notifyInboxRpcFailure(
          updateEpisode(item, orch, item.later ? "restore" : "later"),
          "mark read",
          args.notifyError,
        ),
    })
  }

  const availableItemsRef = useLatest(availableItems)
  const availableSignature = episodeSignature(availableItems)
  const selectedIdRef = useLatest(args.selectedId)
  const attemptedResolved = useRef(new Set<string>())
  const resolveEpisodes = useCallback(
    (items: readonly AttentionInboxItem[], visit: { taskId: string; tabId: string }) => {
      const currentKeys = new Set(items.map(episodeKey))
      for (const attempted of attemptedResolved.current) {
        if (!currentKeys.has(attempted)) attemptedResolved.current.delete(attempted)
      }
      for (const item of visitResolvedEpisodes(items, visit)) {
        const key = episodeKey(item)
        if (attemptedResolved.current.has(key)) continue
        attemptedResolved.current.add(key)
        notifyInboxRpcFailure(updateEpisode(item, orch, "read"), "mark read", notifyErrorRef.current)
      }
    },
    [orch],
  )

  function resolveVisited(taskId: string, tabId: string): void {
    resolveEpisodes(availableItemsRef.current, { taskId, tabId })
    writeInboxVisit(args.kv, { taskId, tabId, at: Date.now() })
  }

  useEffect(() => {
    const currentItems = availableItemsRef.current
    if (episodeSignature(currentItems) !== availableSignature) return
    const selectedId = selectedIdRef.current
    if (!selectedId) return
    const activeTab = activeTabIdFor(selectedId)
    if (!activeTab) return
    resolveEpisodes(currentItems, { taskId: selectedId, tabId: activeTab })
  }, [availableSignature, resolveEpisodes])

  return { availableItems, counts, openItem, openTask, show, resolveVisited }
}
