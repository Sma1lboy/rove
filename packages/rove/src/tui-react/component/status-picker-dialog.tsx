/** @jsxImportSource @opentui/react */

import { TASK_STATUSES, type TaskStatus } from "@sma1lboy/rove-core/types/task.ts"
import { useState } from "react"
import type { PickerWindow } from "../../tui/component/new-task-dialog/state"
import { clampCursor } from "../../tui/component/new-task-dialog/state"
import { useT } from "../i18n"
import { useBindings } from "../lib/keymap"
import { type DialogContext, showDialog, useDialog, useDialogPaddingX } from "../ui/dialog"
import { DialogFooter, DialogHeader } from "../ui/dialog-parts"
import { PickerList } from "./new-task-dialog/picker-list"

const STATUS_LABEL_KEY: Record<TaskStatus, string> = {
  backlog: "tasks.status.backlog",
  in_progress: "tasks.status.inProgress",
  in_review: "tasks.status.inReview",
  done: "tasks.status.done",
  canceled: "tasks.status.canceled",
  error: "tasks.status.error",
}

export function StatusPickerDialogView(props: {
  current: TaskStatus
  onSubmit: (value: TaskStatus) => void
  onCancel: () => void
}) {
  const dialog = useDialog()
  const t = useT()
  const padX = useDialogPaddingX()

  const [cursor, setCursor] = useState(() => Math.max(0, TASK_STATUSES.indexOf(props.current)))

  const window: PickerWindow = { items: [...TASK_STATUSES], start: 0, total: TASK_STATUSES.length }

  function move(delta: 1 | -1): void {
    setCursor((c) => clampCursor(c + delta, TASK_STATUSES.length))
  }

  function commit(status: TaskStatus): void {
    props.onSubmit(status)
    dialog.clear()
  }

  const rows = TASK_STATUSES.map((status, i) => ({
    key: `${i}:${status}`,
    body: t(STATUS_LABEL_KEY[status]),
    accent: status === props.current,
    dim: status === props.current ? t("tasks.setStatus.current") : undefined,
  }))

  useBindings(() => ({
    bindings: [
      { key: "up", cmd: () => move(-1) },
      { key: "down", cmd: () => move(1) },
      { key: "return", cmd: () => commit(TASK_STATUSES[cursor] ?? props.current) },
    ],
  }))

  return (
    <box paddingLeft={padX} paddingRight={padX} gap={1}>
      <DialogHeader title={t("tasks.setStatus.title")} onClose={() => props.onCancel()} />
      <PickerList
        window={window}
        cursor={cursor}
        rows={rows}
        onPick={(absoluteIndex) => commit(TASK_STATUSES[absoluteIndex] ?? props.current)}
        paddingBottom={1}
      />
      <DialogFooter>{t("tasks.setStatus.footer")}</DialogFooter>
    </box>
  )
}

function show(dialog: DialogContext, opts: { current: TaskStatus }): Promise<TaskStatus | undefined> {
  return showDialog<TaskStatus>(dialog, (resolve) => (
    <StatusPickerDialogView current={opts.current} onSubmit={(v) => resolve(v)} onCancel={() => resolve(undefined)} />
  ))
}

export const StatusPickerDialog = {
  show,
}
