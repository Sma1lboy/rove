import pulseUrl from "@sma1lboy/rove-client/assets/pulse.wav?url"
import {
  AlertWatch,
  type NotificationKind,
  type TaskAlert,
  farSessions,
  shouldAlert,
  shouldPlaySound,
  shouldShowToast,
  silentAlert,
} from "@sma1lboy/rove-core/lib/pure/notify-state.ts"
import { useEffect, useRef } from "react"
import type { TabRow, TaskRow } from "rove-bridge/protocol"
import { botNoticeTab, newBotReplies, openNotice } from "../bots/bot-notice.ts"
import { chatsAsBot } from "../bots/bots.ts"
import { t } from "../i18n/index.ts"
import { everyRow } from "../lib/every-row.ts"
import type { AppModel } from "../model.ts"
import { showsFailureOf } from "../new-session/opening-session.ts"
import { tabLabel } from "../rail/rail.ts"
import { lateFile } from "../relay/relay-transport.ts"
import { pushState, showTaskNotice } from "../relay/web-push.ts"
import { prefsStore } from "../settings/prefs.ts"
import { type ToastTone, dismissGoneTaskToasts, dismissTaskToasts, newSession, toast } from "../ui.ts"
import { attended, onAttended } from "./attended.ts"
import { inboxBadge } from "./inbox.ts"

const TONE: Record<NotificationKind, ToastTone> = { done: "success", needs_input: "question", error: "error" }

export function chime(volume: number): void {
  void lateFile(pulseUrl)
    .then((url) => {
      const audio = new Audio(url)
      audio.volume = Math.min(1, Math.max(0, volume))
      return audio.play()
    })
    .catch(() => undefined)
}

async function desktopNotice(model: AppModel, task: TaskRow, kind: NotificationKind, body: string): Promise<void> {
  if (attended() || typeof Notification === "undefined" || Notification.permission !== "granted") return
  const told = model.viewing.saysAway()
  model.reportViewing()
  if (told && (await pushState(model.client).catch(() => "off")) === "on") return
  await showTaskNotice(task.id, kind, task.label, body)
}

export function allowDesktopNotices(): void {
  if (typeof Notification !== "undefined" && Notification.permission === "default")
    void Notification.requestPermission()
}

export const watching = (model: Pick<AppModel, "isOpen">, taskId: string) => model.isOpen(taskId) && attended()

export function noticeState({ kind, ask }: Pick<TaskAlert, "kind" | "ask">, activity: string | undefined): string {
  const state = ask?.state ?? (kind === "done" ? "turn_complete" : (activity ?? ""))
  return t(inboxBadge(state).stateKey)
}

function noticeTitle(name: string, tabs: readonly TabRow[] | undefined, tabId: string | undefined): string {
  if (!tabId || !tabs) return name
  const engines = tabs.filter((tab) => tab.kind === "engine")
  const source = engines.find((tab) => tab.id === tabId)
  if (!source || engines.length < 2) return name
  return `${name} · ${tabLabel(source)}`
}

export function showNotice(
  model: AppModel,
  task: TaskRow,
  kind: NotificationKind,
  state: string,
  tabId?: string,
  ask?: string,
) {
  const key = task.id
  const selected = model.selection.get()
  const otherTab = tabId && selected.taskId === key && selected.tabId && selected.tabId !== tabId
  if (model.isOpen(key) && !otherTab) return
  if (newSession.get() && showsFailureOf(key)) return
  dismissTaskToasts(key, tabId, true)
  const name = noticeTitle(task.label, model.tabs.get()[key], tabId)
  toast(`${name} · ${state}`, TONE[kind], {
    label: t("workspace.openTask"),
    run: () => openNotice(model, key, tabId),
    taskId: key,
    tabId,
    notice: { name, state, ...(ask ? { ask } : {}) },
  })
}

export function useCrossTaskNotices(model: AppModel): void {
  const previous = useRef<Map<string, TaskRow> | null>(null)
  useEffect(() => {
    const watch = new AlertWatch()
    const check = () => {
      const payload = model.tasks.get()
      if (!payload) return
      const tasks = new Map<string, TaskRow>()
      const next = new Map<string, string>()
      const rows = everyRow(model)
      for (const task of rows) {
        if (task.archived || task.deleting) continue
        tasks.set(task.id, task)
        next.set(task.id, task.activity?.state ?? "")
      }
      dismissGoneTaskToasts(tasks)
      const before = previous.current
      previous.current = tasks
      const { prefs } = prefsStore.get()
      const byTab = new Set<string>()
      if (before && prefs.crossTask && prefs.finishedAlerts && shouldShowToast("done", prefs.toast)) {
        for (const task of tasks.values()) {
          if (task.muted) continue
          const replies = newBotReplies(before.get(task.id), task, model.tabs.get()[task.id])
          if (!replies) continue
          byTab.add(task.id)
          for (const id of replies) showNotice(model, task, "done", noticeState({ kind: "done" }, undefined), id)
        }
      }
      const call = (alert: TaskAlert) => {
        const { taskId: key, kind, ask } = alert
        const task = everyRow(model).find((row) => row.id === key)
        const { prefs } = prefsStore.get()
        if (!prefs.crossTask || !task || task.deleting) return
        if (!shouldAlert({ kind, turnEnd: true }, prefs.finishedAlerts, task.muted)) return
        const state = noticeState(alert, task.activity?.state)
        if (shouldShowToast(kind, prefs.toast) && !(kind === "done" && byTab.has(key))) {
          showNotice(
            model,
            task,
            kind,
            state,
            ask?.tabId ?? (chatsAsBot(task) ? botNoticeTab(task, model.tabs.get()[key]) : undefined),
            payload.gates?.find((gate) => gate.id === ask?.gateId)?.question,
          )
        }
        const silent = silentAlert(alert, task.dispatcherTaskId !== undefined)
        if (!watching(model, key) && shouldPlaySound({ silent }, prefs.sound, task.muted)) {
          chime(prefs.soundVolume)
          void desktopNotice(model, task, kind, state).catch(() => undefined)
        }
      }
      watch.next(next, payload.attention, call, farSessions(rows), (id) => tasks.get(id)?.activity?.since)
    }
    const clearOpen = () => {
      const { taskId, tabId } = model.selection.get()
      if (taskId) dismissTaskToasts(taskId, tabId)
    }
    const onVisible = () => {
      if (watching(model, model.selection.get().taskId ?? "")) clearOpen()
    }
    check()
    clearOpen()
    document.addEventListener("visibilitychange", onVisible)
    const offAttended = onAttended(onVisible)
    const offTasks = model.tasks.subscribe(check)
    const offSelection = model.selection.subscribe(clearOpen)
    return () => {
      watch.close()
      document.removeEventListener("visibilitychange", onVisible)
      offAttended()
      offTasks()
      offSelection()
    }
  }, [model])
}
