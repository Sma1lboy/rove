import pulseUrl from "@sma1lboy/rove-client/assets/pulse.wav?url"
import {
  AlertWatch,
  type NotificationKind,
  farSessions,
  shouldAlert,
  shouldPlaySound,
  shouldShowToast,
  silentAlert,
} from "@sma1lboy/rove-core/lib/pure/notify-state.ts"
import { useEffect, useRef } from "react"
import type { TabRow, TaskRow } from "rove-bridge/protocol"
import { botNoticeTab, newBotReplies, openNotice } from "../bots/bot-notice.ts"
import { isBot } from "../bots/bots.ts"
import { t } from "../i18n/index.ts"
import { everyRow } from "../lib/every-row.ts"
import type { AppModel } from "../model.ts"
import { tabLabel } from "../rail/rail.ts"
import { showTaskNotice } from "../relay/web-push.ts"
import { prefsStore } from "../settings/prefs.ts"
import { type ToastTone, dismissGoneTaskToasts, dismissTaskToasts, toast } from "../ui.ts"

const GLYPH: Record<NotificationKind, string> = { done: "✓", needs_input: "?", error: "✕" }
const TONE: Record<NotificationKind, ToastTone> = { done: "success", needs_input: "question", error: "error" }

export function chime(volume: number): void {
  const audio = new Audio(pulseUrl)
  audio.volume = Math.min(1, Math.max(0, volume))
  void audio.play().catch(() => undefined)
}

function desktopNotice(taskId: string, kind: NotificationKind, title: string): void {
  if (!document.hidden || typeof Notification === "undefined" || Notification.permission !== "granted") return
  void showTaskNotice(taskId, kind, title, GLYPH[kind]).catch(() => undefined)
}

export function allowDesktopNotices(): void {
  if (typeof Notification !== "undefined" && Notification.permission === "default") {
    void Notification.requestPermission()
  }
}

function noticeTitle(name: string, tabs: readonly TabRow[] | undefined, tabId: string | undefined): string {
  if (!tabId || !tabs) return name
  const engines = tabs.filter((tab) => tab.kind === "engine")
  const source = engines.find((tab) => tab.id === tabId)
  if (!source || engines.length < 2) return name
  return `${name} · ${tabLabel(source)}`
}

function showNotice(model: AppModel, task: TaskRow, kind: NotificationKind, tabId?: string) {
  const key = task.id
  const selected = model.selection.get()
  const otherTab = tabId && selected.taskId === key && selected.tabId && selected.tabId !== tabId
  if (model.isOpen(key) && !otherTab) return
  toast(noticeTitle(task.label, model.tabs.get()[key], tabId), TONE[kind], {
    label: t("workspace.openTask"),
    run: () => openNotice(model, key, tabId),
    taskId: key,
    tabId,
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
          for (const id of replies) showNotice(model, task, "done", id)
        }
      }
      watch.next(
        next,
        payload.attention,
        (alert) => {
          const { taskId: key, kind, ask } = alert
          const task = everyRow(model).find((row) => row.id === key)
          const { prefs } = prefsStore.get()
          if (!prefs.crossTask || !task || task.deleting) return
          if (!shouldAlert({ kind, turnEnd: true }, prefs.finishedAlerts, task.muted)) return
          if (shouldShowToast(kind, prefs.toast) && !(kind === "done" && byTab.has(key))) {
            showNotice(
              model,
              task,
              kind,
              ask?.tabId ?? (isBot(task) ? botNoticeTab(task, model.tabs.get()[key]) : undefined),
            )
          }
          const silent = silentAlert(alert, task.dispatcherTaskId !== undefined)
          if (!model.isOpen(key) && shouldPlaySound({ silent }, prefs.sound, task.muted)) {
            chime(prefs.soundVolume)
            desktopNotice(key, kind, task.label)
          }
        },
        farSessions(rows),
      )
    }
    const clearOpen = () => {
      const { taskId, tabId } = model.selection.get()
      if (taskId) dismissTaskToasts(taskId, tabId)
    }
    check()
    clearOpen()
    const offTasks = model.tasks.subscribe(check)
    const offSelection = model.selection.subscribe(clearOpen)
    return () => {
      watch.close()
      offTasks()
      offSelection()
    }
  }, [model])
}
