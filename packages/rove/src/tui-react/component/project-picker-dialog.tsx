/** @jsxImportSource @opentui/react */
/**
 * "Move session to" dialog: a plain pick over Ungrouped (first, when offered) and the saved projects, no free text.
 * The move only regroups the row; the picker says nothing about directories
 * because none change.
 */

import { sidebarProjectLabel } from "@sma1lboy/rove-client/sidebar/groups.ts"
import { useState } from "react"
import { clampCursor, windowAround } from "../../tui/component/new-task-dialog/state"
import { useT } from "../i18n"
import { useBindings } from "../lib/keymap"
import { type DialogContext, showDialog, useDialog, useDialogPaddingX } from "../ui/dialog"
import { DialogFooter, DialogHeader } from "../ui/dialog-parts"
import { PickerList } from "./new-task-dialog/picker-list"

const UNGROUPED = ""

export function ProjectPickerDialogView(props: {
  projects: readonly string[]
  /** Offer Ungrouped as the first entry; picking it submits `null`. */
  ungrouped?: boolean
  onSubmit: (repo: string | null) => void
  onCancel: () => void
}) {
  const dialog = useDialog()
  const t = useT()
  const padX = useDialogPaddingX()
  const [cursor, setCursor] = useState(0)

  // `UNGROUPED` is no repo path, so it can share the list with the projects.
  const choices = props.ungrouped ? [UNGROUPED, ...props.projects] : [...props.projects]
  const window = windowAround(choices, cursor)
  const rows = window.items.map((repo, index) => ({
    key: repo,
    body: repo === UNGROUPED ? t("tasks.moveToProject.ungrouped") : sidebarProjectLabel(repo, props.projects),
    accent: window.start + index === cursor,
  }))

  function commit(index: number): void {
    const repo = choices[index]
    if (repo === undefined) return
    props.onSubmit(repo === UNGROUPED ? null : repo)
    dialog.clear()
  }

  useBindings(() => ({
    bindings: [
      { key: "up", cmd: () => setCursor((c) => clampCursor(c - 1, choices.length)) },
      { key: "down", cmd: () => setCursor((c) => clampCursor(c + 1, choices.length)) },
      { key: "return", cmd: () => commit(cursor) },
    ],
  }))

  return (
    <box paddingLeft={padX} paddingRight={padX} gap={1}>
      <DialogHeader title={t("tasks.moveToProject.title")} onClose={() => props.onCancel()} />
      <PickerList window={window} cursor={cursor} rows={rows} onPick={commit} paddingBottom={1} />
      <DialogFooter>{t("tasks.moveToProject.footer")}</DialogFooter>
    </box>
  )
}

/** Open the picker and resolve with the chosen project's repo — `null` for Ungrouped, `undefined` on cancel. */
function show(
  dialog: DialogContext,
  opts: { projects: readonly string[]; ungrouped?: boolean },
): Promise<string | null | undefined> {
  return showDialog<string | null>(dialog, (resolve) => (
    <ProjectPickerDialogView
      projects={opts.projects}
      ungrouped={opts.ungrouped}
      onSubmit={(repo) => resolve(repo)}
      onCancel={() => resolve(undefined)}
    />
  ))
}

export const ProjectPickerDialog = {
  show,
}
