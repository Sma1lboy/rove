import pulseUrl from "@sma1lboy/rove-client/assets/pulse.wav?url"
import {
  type NotificationKind,
  attentionEdges,
  attentionKindFor,
  shouldAlert,
  shouldPlaySound,
  shouldShowToast,
} from "@sma1lboy/rove-core/lib/notify-state.ts"
import { useEffect, useRef } from "react"
import type { TabRow, TaskRow } from "rove-bridge/protocol"
import { botNoticeTab, newBotReplies, openBotNotice } from "./bot-notice.ts"
import { isBot } from "./bots.ts"
import { t } from "./i18n/index.ts"
import { isNarrow } from "./layout.ts"
import type { AppModel } from "./model.ts"
import { narrowView } from "./panel-layout.ts"
import { prefsStore } from "./prefs.ts"
import { tabLabel } from "./rail.ts"
import { type ToastTone, dismissTaskToasts, toast, toasts } from "./ui.ts"
import { showTaskNotice } from "./web-push.ts"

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
  const label = tabLabel(source)
  const duplicate = engines.some((tab) => tab.id !== tabId && tabLabel(tab) === label)
  return `${name} · ${duplicate ? tabId : label}`
}

function showNotice(model: AppModel, task: TaskRow, kind: NotificationKind, tabId?: string) {
  const key = task.id
  const selected = model.selection.get()
  const otherTab = tabId && selected.taskId === key && selected.tabId && selected.tabId !== tabId
  if (model.isOpen(key) && !otherTab) return
  toast(noticeTitle(task.label, model.tabs.get()[key], tabId), TONE[kind], {
    label: t("workspace.openTask"),
    run: () => {
      if (!isBot(task)) return model.select(key)
      if (!openBotNotice(model, key, tabId)) return toast(t("inbox.noticeUnavailable"), "error")
      if (isNarrow()) narrowView.set("terminal")
    },
    taskId: key,
    tabId,
  })
}

export function useCrossTaskNotices(model: AppModel): void {
  const previous = useRef<{ states: Map<string, string>; tasks: Map<string, TaskRow> } | null>(null)
  useEffect(() => {
    const check = () => {
      const payload = model.tasks.get()
      if (!payload) return
      const tasks = new Map<string, TaskRow>()
      const next = new Map<string, string>()
      for (const task of payload.tasks) {
        if (task.archived || task.deleting) continue
        tasks.set(task.id, task)
        if (task.activity) next.set(task.id, task.activity.state)
      }
      for (const item of toasts.get()) {
        const id = item.action?.taskId
        if (id && !tasks.has(id)) dismissTaskToasts(id)
      }
      const before = previous.current
      const edges = attentionEdges(before?.states ?? null, next, null, attentionKindFor)
      previous.current = { states: next, tasks }
      const { prefs } = prefsStore.get()
      if (!prefs.crossTask) return
      const byTab = new Set<string>()
      if (before && prefs.finishedAlerts && shouldShowToast("done", prefs.toast)) {
        for (const task of tasks.values()) {
          const replies = newBotReplies(before.tasks.get(task.id), task, model.tabs.get()[task.id])
          if (!replies) continue
          byTab.add(task.id)
          for (const id of replies) showNotice(model, task, "done", id)
        }
      }
      for (const { key, kind } of edges) {
        const task = tasks.get(key)
        if (!task || !shouldAlert({ kind, turnEnd: true }, prefs.finishedAlerts)) continue
        if (shouldShowToast(kind, prefs.toast) && !(kind === "done" && byTab.has(key))) {
          showNotice(model, task, kind, isBot(task) ? botNoticeTab(task, model.tabs.get()[key]) : undefined)
        }
        if (!model.isOpen(key) && shouldPlaySound({}, prefs.sound)) {
          chime(prefs.soundVolume)
          desktopNotice(key, kind, task.label)
        }
      }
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
      offTasks()
      offSelection()
    }
  }, [model])
}
