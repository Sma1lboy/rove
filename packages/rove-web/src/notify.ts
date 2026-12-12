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
import type { TaskRow } from "rove-bridge/protocol"
import { botNoticeTab, openBotNotice } from "./bot-notice.ts"
import { isBot } from "./bots.ts"
import { t } from "./i18n/index.ts"
import { isNarrow } from "./layout.ts"
import type { AppModel } from "./model.ts"
import { narrowView } from "./panel-layout.ts"
import { prefsStore } from "./prefs.ts"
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

export function useCrossTaskNotices(model: AppModel): void {
  const previous = useRef<Map<string, string> | null>(null)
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
      const edges = attentionEdges(previous.current, next, null, attentionKindFor)
      previous.current = next
      const { prefs } = prefsStore.get()
      if (!prefs.crossTask) return
      for (const { key, kind } of edges) {
        if (model.isOpen(key) || !shouldAlert({ kind, turnEnd: true }, prefs.finishedAlerts)) continue
        const task = tasks.get(key)
        if (!task) continue
        const title = task.label
        if (shouldShowToast(kind, prefs.toast)) {
          const bot = isBot(task)
          const tabId = bot ? botNoticeTab(task, model.tabs.get()[key]) : undefined
          toast(title, TONE[kind], {
            label: t("workspace.openTask"),
            run: () => {
              if (!bot) return model.select(key)
              if (!openBotNotice(model, key, tabId)) return toast(t("inbox.noticeUnavailable"), "error")
              if (isNarrow()) narrowView.set("terminal")
            },
            taskId: key,
          })
        }
        if (shouldPlaySound({}, prefs.sound)) {
          chime(prefs.soundVolume)
          desktopNotice(key, kind, title)
        }
      }
    }
    const clearOpen = () => {
      const open = model.selection.get().taskId
      if (open) dismissTaskToasts(open)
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
