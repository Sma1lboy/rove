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
import { toast } from "./ui.ts"
import { showTaskNotice } from "./web-push.ts"

const GLYPH: Record<NotificationKind, string> = { done: "✓", needs_input: "?", error: "✕" }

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
      const open = model.selection.get().taskId
      const titles = new Map(payload.tasks.map((task) => [task.id, task.label]))
      for (const { key, kind } of edges) {
        if (key === open || !shouldAlert({ kind, turnEnd: true }, prefs.finishedAlerts)) continue
        const title = titles.get(key) ?? key
        if (shouldShowToast(kind, prefs.toast))
          toast(`${GLYPH[kind]} ${title}`, kind === "error" ? "error" : "info", {
            label: t("workspace.openTask"),
            run: () => model.select(key),
          })
        if (shouldPlaySound({}, prefs.sound)) {
          chime(prefs.soundVolume)
          desktopNotice(key, kind, title)
        }
      }
    }
    check()
    return model.tasks.subscribe(check)
  }, [model])
}
