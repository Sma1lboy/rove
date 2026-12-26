/** @jsxImportSource @opentui/react */

import { useState } from "react"
import type { PickerWindow } from "../../tui/component/new-task-dialog/state"
import { clampCursor } from "../../tui/component/new-task-dialog/state"
import { useT } from "../i18n"
import { useBindings } from "../lib/keymap"
import { type DialogContext, showDialog, useDialog, useDialogPaddingX } from "../ui/dialog"
import { DialogFooter, DialogHeader } from "../ui/dialog-parts"
import { PickerList } from "./new-task-dialog/picker-list"

export type EngineProfilesPick = { readonly add: true } | { readonly remove: string }

export function EngineProfilesDialogView(props: {
  engineName: string
  profiles: readonly { readonly name: string; readonly description?: string }[]
  onSubmit: (pick: EngineProfilesPick) => void
  onCancel: () => void
}) {
  const dialog = useDialog()
  const t = useT()
  const padX = useDialogPaddingX()
  const [cursor, setCursor] = useState(0)
  const total = props.profiles.length + 1

  function commit(pick: EngineProfilesPick | undefined): void {
    if (!pick) return
    props.onSubmit(pick)
    dialog.clear()
  }
  const removeAt = (i: number) => {
    const name = props.profiles[i]?.name
    return name ? { remove: name } : undefined
  }

  const rows = [
    ...props.profiles.map((profile) => ({ key: profile.name, body: profile.name, dim: profile.description })),
    { key: "+", body: t("settings.engines.profiles.add"), dim: undefined },
  ]

  const window: PickerWindow = { items: rows.map((row) => row.body), start: 0, total }

  useBindings(() => ({
    bindings: [
      { key: "up", cmd: () => setCursor((c) => clampCursor(c - 1, total)) },
      { key: "down", cmd: () => setCursor((c) => clampCursor(c + 1, total)) },
      { key: "return", cmd: () => (cursor === total - 1 ? commit({ add: true }) : undefined) },
      { key: "x", cmd: () => commit(removeAt(cursor)) },
    ],
  }))

  return (
    <box paddingLeft={padX} paddingRight={padX} gap={1}>
      <DialogHeader
        title={t("settings.engines.profiles.title", { name: props.engineName })}
        onClose={() => props.onCancel()}
      />
      <PickerList
        window={window}
        cursor={cursor}
        rows={rows}
        onPick={(i) => (i === total - 1 ? commit({ add: true }) : setCursor(i))}
        paddingBottom={1}
      />
      <DialogFooter>
        {t(cursor === total - 1 ? "settings.engines.profiles.footerAdd" : "settings.engines.profiles.footerRemove")}
      </DialogFooter>
    </box>
  )
}

function show(
  dialog: DialogContext,
  opts: { engineName: string; profiles: readonly { readonly name: string; readonly description?: string }[] },
): Promise<EngineProfilesPick | undefined> {
  return showDialog<EngineProfilesPick>(dialog, (resolve) => (
    <EngineProfilesDialogView {...opts} onSubmit={(v) => resolve(v)} onCancel={() => resolve(undefined)} />
  ))
}

export const EngineProfilesDialog = { show }
