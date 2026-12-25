/** @jsxImportSource @opentui/react */

import type { TextareaRenderable } from "@opentui/core"
import { useRef, useState } from "react"
import { sentDraft } from "../../../state/drafts"
import { clampCursor, windowAround } from "../../../tui/component/new-task-dialog/state"
import { PickerList } from "../../component/new-task-dialog/picker-list"
import { SessionComposer } from "../../component/session-composer"
import { useT } from "../../i18n"
import { useBindings } from "../../lib/keymap"
import { useFormDraft } from "../../lib/use-form-draft"
import { type DialogContext, showDialog, useDialogPaddingX } from "../../ui/dialog"
import { DialogChoice } from "../../ui/dialog-choice"
import { DialogFooter, DialogHeader } from "../../ui/dialog-parts"
import type { HeldItem, HeldQueue, QueueReply } from "./held-queue"

type T = ReturnType<typeof useT>

const MESSAGE_MAX = 600
const ROW_MAX = 48

const clip = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max)}…` : text)

const restartState = ({ waits }: HeldItem): string =>
  waits === "unsure" ? "failed" : waits === "draft" || waits === "commands" ? waits : "waits"

const stateOf = (t: T, item: HeldItem): string =>
  item.restart
    ? t(`terminal.queue.restart.${restartState(item)}`)
    : t(`terminal.queue.state.${item.waits === undefined || item.waits === "line" ? "rest" : item.waits}`)

function QueuedPicker(props: {
  items: readonly HeldItem[]
  onPick: (item: HeldItem | undefined) => void
}) {
  const t = useT()
  const padX = useDialogPaddingX()
  const [cursor, setCursor] = useState(0)
  const byId = new Map(props.items.map((item) => [item.id, item]))
  const window = windowAround([...byId.keys()], cursor)
  const rows = window.items.flatMap((id) => {
    const item = byId.get(id)
    return item ? [{ key: id, body: stateOf(t, item), dim: clip(item.text.replace(/\s+/g, " ").trim(), ROW_MAX) }] : []
  })
  useBindings(() => ({
    bindings: [
      { key: "up", cmd: () => setCursor((c) => clampCursor(c - 1, props.items.length)) },
      { key: "down", cmd: () => setCursor((c) => clampCursor(c + 1, props.items.length)) },
      { key: "return", cmd: () => props.onPick(props.items[cursor]) },
    ],
  }))
  return (
    <box paddingLeft={padX} paddingRight={padX} gap={1}>
      <DialogHeader title={t("terminal.queue.title")} onClose={() => props.onPick(undefined)} />
      <PickerList window={window} cursor={cursor} rows={rows} onPick={(index) => props.onPick(props.items[index])} />
      <DialogFooter>{t("terminal.queue.footer")}</DialogFooter>
    </box>
  )
}

function QueuedEditor(props: { draftKey: string; text: string; onSubmit: (text: string | undefined) => void }) {
  const t = useT()
  const editor = useRef<TextareaRenderable | null>(null)
  const form = useFormDraft(props.draftKey, { text: props.text })
  return (
    <SessionComposer
      title={t("terminal.queue.editTitle")}
      editor={editor}
      initialPrompt={form.opened.text}
      onEdit={(text) => form.patch({ text })}
      editing
      edit={() => {}}
      action={t("terminal.queue.save")}
      submit={() => {
        const text = editor.current?.plainText ?? ""
        if (text.trim()) props.onSubmit(text)
      }}
      cancel={() => props.onSubmit(undefined)}
      legend={t("terminal.queue.editFooter")}
    />
  )
}

export async function changeQueued(
  dialog: DialogContext,
  t: T,
  queue: HeldQueue,
  items: readonly HeldItem[],
): Promise<QueueReply | undefined> {
  const item =
    items.length === 1
      ? items[0]
      : await showDialog<HeldItem>(dialog, (resolve) => <QueuedPicker items={items} onPick={resolve} />)
  if (!item) return
  const hint =
    item.waits === "unsure"
      ? item.restart
        ? "restart.failedHint"
        : "unsureHint"
      : item.waits === "aside"
        ? "asideHint"
        : undefined
  const mine = hint !== undefined || (!item.notice && item.waits !== "sending")
  const quiet = item.waits === "quiet"
  const note = quiet ? "quietHint" : hint
  const act = await DialogChoice.show<"edit" | "back" | "send">(dialog, {
    title: stateOf(t, item),
    message: [...(note ? [t(`terminal.queue.${note}`)] : []), clip(item.text, MESSAGE_MAX)].join("\n\n"),
    options: [
      { value: undefined, label: t("terminal.queue.leave") },
      ...(quiet ? [{ value: "send" as const, label: t("terminal.queue.sendNow") }] : []),
      ...(mine && !hint && !item.restart ? [{ value: "edit" as const, label: t("terminal.queue.edit") }] : []),
      ...(mine
        ? [{ value: "back" as const, label: t(hint ? "terminal.queue.clear" : "terminal.queue.takeBack") }]
        : []),
    ],
  })
  if (act === "back") return queue.cancel(item.id)
  if (act === "send") return queue.send(item.id)
  if (act !== "edit") return
  const key = `queued/${item.id}`
  const text = await showDialog<string>(dialog, (resolve) => (
    <QueuedEditor draftKey={key} text={item.text} onSubmit={resolve} />
  ))
  if (text === undefined || text === item.text) return
  const sent = sentDraft(key)
  const reply = await queue.edit(item.id, text)
  if (!reply?.reason) sent()
  return reply
}
