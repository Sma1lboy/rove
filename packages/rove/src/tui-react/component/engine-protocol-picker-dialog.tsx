/** @jsxImportSource @opentui/react */

import { ENGINE_PROTOCOLS } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { engineEntry } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { useState } from "react"
import type { PickerWindow } from "../../tui/component/new-task-dialog/state"
import { clampCursor } from "../../tui/component/new-task-dialog/state"
import { useT } from "../i18n"
import { useBindings } from "../lib/keymap"
import { type DialogContext, showDialog, useDialog, useDialogPaddingX } from "../ui/dialog"
import { DialogFooter, DialogHeader } from "../ui/dialog-parts"
import { PickerList } from "./new-task-dialog/picker-list"

const NO_ENGINE_PROTOCOL = ""

const CHOICES: readonly string[] = [...ENGINE_PROTOCOLS, NO_ENGINE_PROTOCOL]

export function EngineProtocolPickerDialogView(props: {
  engineId: string
  onSubmit: (protocol: string) => void
  onCancel: () => void
}) {
  const dialog = useDialog()
  const t = useT()
  const padX = useDialogPaddingX()
  const [cursor, setCursor] = useState(0)

  const window: PickerWindow = { items: [...CHOICES], start: 0, total: CHOICES.length }

  function commit(protocol: string | undefined): void {
    if (protocol === undefined) return
    props.onSubmit(protocol)
    dialog.clear()
  }

  const rows = CHOICES.map((protocol, i) => ({
    key: `${i}:${protocol || "none"}`,
    body: protocol ? engineEntry(protocol).displayName : t("settings.engines.protocolNone"),
    dim: protocol || undefined,
  }))

  useBindings(() => ({
    bindings: [
      { key: "up", cmd: () => setCursor((c) => clampCursor(c - 1, CHOICES.length)) },
      { key: "down", cmd: () => setCursor((c) => clampCursor(c + 1, CHOICES.length)) },
      { key: "return", cmd: () => commit(CHOICES[cursor]) },
    ],
  }))

  return (
    <box paddingLeft={padX} paddingRight={padX} gap={1}>
      <DialogHeader
        title={t("settings.engines.protocolTitle", { id: props.engineId })}
        onClose={() => props.onCancel()}
      />
      <PickerList
        window={window}
        cursor={cursor}
        rows={rows}
        onPick={(absoluteIndex) => commit(CHOICES[absoluteIndex])}
        paddingBottom={1}
      />
      <DialogFooter>{t("settings.engines.protocolFooter")}</DialogFooter>
    </box>
  )
}

function show(dialog: DialogContext, opts: { engineId: string }): Promise<string | undefined> {
  return showDialog<string>(dialog, (resolve) => (
    <EngineProtocolPickerDialogView
      engineId={opts.engineId}
      onSubmit={(v) => resolve(v)}
      onCancel={() => resolve(undefined)}
    />
  ))
}

export const EngineProtocolPickerDialog = {
  show,
}
