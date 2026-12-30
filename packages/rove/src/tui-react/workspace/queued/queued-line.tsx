/** @jsxImportSource @opentui/react */

import type { TabStatus } from "@sma1lboy/rove-daemon/daemon/tasks/row-status.ts"
import { useEffect, useRef } from "react"
import { useNotifications } from "../../context/notifications"
import { useTheme } from "../../context/theme"
import { useT } from "../../i18n"
import { useDialog } from "../../ui/dialog"
import { type HeldQueue, type QueueReply, useHeldQueue } from "./held-queue"
import { changeQueued } from "./queued-dialog"

export function QueuedLine(props: {
  taskId: string
  tabId: string
  queue: HeldQueue
  status: TabStatus | undefined
  pollMs?: number
}) {
  const { theme } = useTheme()
  const t = useT()
  const dialog = useDialog()
  const notif = useNotifications()
  const held = useHeldQueue(props.queue, props.taskId, props.tabId, props.status, props.pollMs)
  const { unread, refresh } = held
  const refused = (title: string) => notif.notify({ kind: "error", taskId: props.taskId, tabId: props.tabId, title })
  const told = useRef(new Set<string>())
  // biome-ignore lint/correctness/useExhaustiveDependencies: each failed switch is said once, as the queue is read
  useEffect(() => {
    for (const { id, restart, waits, lastError } of held.items) {
      if (!restart || waits !== "unsure" || told.current.has(id)) continue
      told.current.add(id)
      refused(t(`terminal.queue.switch.${lastError === "CANNOT_RESUME" ? "failedResume" : "failed"}`))
      void props.queue.cancel(id).then(refresh, () => {})
    }
  }, [held.items])
  const items = held.items.filter(({ restart, waits }) => !restart || waits === "draft" || waits === "commands")
  if (unread)
    return (
      <text fg={theme.warning} paddingLeft={1} flexShrink={0} wrapMode="none" truncate>
        {t("terminal.queue.unread")}
      </text>
    )
  if (items.length === 0) return null
  const waiting = items.filter((item) => item.waits !== "unsure" && item.waits !== "aside")
  const aside = items.filter((item) => item.waits === "aside").length
  const check = items.length - waiting.length - aside
  const next = waiting[0]?.waits
  const open = async () => {
    try {
      const reply: QueueReply | undefined = await changeQueued(dialog, t, props.queue, items)
      const { reason, sending } = reply ?? {}
      const why = reason === "pasting" ? reason : sending === false && reason !== "not-found" ? "stillWaits" : "gone"
      if (reason) refused(t(`terminal.queue.${why}`))
    } catch (err) {
      refused(err instanceof Error ? err.message : String(err))
    }
    await refresh()
  }
  return (
    <box
      flexDirection="row"
      flexWrap="wrap"
      flexShrink={0}
      columnGap={2}
      paddingLeft={1}
      paddingRight={1}
      onMouseDown={(event) => event.stopPropagation()}
      onMouseUp={(event) => {
        event.stopPropagation()
        if (event.button === 0) void open()
      }}
    >
      {check > 0 ? (
        <text fg={theme.warning} wrapMode="none" truncate>
          {t("terminal.queue.check", { count: check })}
        </text>
      ) : null}
      {aside > 0 ? (
        <text fg={theme.warning} wrapMode="none" truncate>
          {t("terminal.queue.aside", { count: aside })}
        </text>
      ) : null}
      {waiting.length > 0 ? (
        <text fg={theme.textMuted} wrapMode="none" truncate>
          {[
            t("terminal.queue.count", { count: waiting.length }),
            ...(next && next !== "line" ? [t(`terminal.queue.next.${next}`)] : []),
          ].join(" · ")}
        </text>
      ) : null}
      <text fg={theme.info} wrapMode="none" flexShrink={0}>
        {`[${t("terminal.queue.show")}]`}
      </text>
    </box>
  )
}
