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
import type { TasksPayload } from "rove-bridge/protocol"
import { t } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { prefsStore } from "./prefs.ts"
import { type ToastTone, dismissTaskToasts, toast } from "./ui.ts"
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

function states(payload: TasksPayload): Map<string, string> {
  const out = new Map<string, string>()
  for (const task of payload.tasks) if (task.activity) out.set(task.id, task.activity.state)
  return out
}

export function useCrossTaskNotices(model: AppModel): void {
  const previous = useRef<Map<string, string> | null>(null)
  useEffect(() => {
    const check = () => {
      const payload = model.tasks.get()
      if (!payload) return
      const next = states(payload)
      const edges = attentionEdges(previous.current, next, null, attentionKindFor)
      previous.current = next
      const { prefs } = prefsStore.get()
      if (!prefs.crossTask) return
      const titles = new Map(payload.tasks.map((task) => [task.id, task.label]))
      for (const { key, kind } of edges) {
        if (model.isOpen(key) || !shouldAlert({ kind, turnEnd: true }, prefs.finishedAlerts)) continue
        const title = titles.get(key) ?? key
        if (shouldShowToast(kind, prefs.toast))
          toast(title, TONE[kind], {
            label: t("workspace.openTask"),
            run: () => model.select(key),
            taskId: key,
          })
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
