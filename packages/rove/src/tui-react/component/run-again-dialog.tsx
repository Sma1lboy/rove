/** @jsxImportSource @opentui/react */

import type { TextareaRenderable } from "@opentui/core"
import { useRef, useState } from "react"
import { useT } from "../i18n"
import { useBindings } from "../lib/keymap"
import { useFormDraft } from "../lib/use-form-draft"
import { type DialogContext, showDialog } from "../ui/dialog"
import { SessionComposer } from "./session-composer"

interface Options {
  taskTitle: string
  prompt: string
  target: string
  draftKey: string
  signal?: AbortSignal
}

export function RunAgainDialogView(
  props: Options & {
    onConfirm: (prompt: string) => void
    onCancel: () => void
  },
) {
  const t = useT()
  const editor = useRef<TextareaRenderable | null>(null)
  const form = useFormDraft(props.draftKey, { prompt: props.prompt })
  const [editing, setEditing] = useState(false)
  const [cancel, setCancel] = useState(false)
  function submit() {
    const prompt = editor.current?.plainText ?? ""
    if (prompt.trim()) props.onConfirm(prompt)
    else setEditing(true)
  }
  function scroll(dir: number, page = false) {
    const el = editor.current
    if (!el) return
    for (let i = 0; i < (page ? el.height : 1); i++) {
      if (dir > 0) el.moveCursorDown()
      else el.moveCursorUp()
    }
  }
  const toggle = () => setEditing((v) => !v)
  useBindings(() => ({
    bindings: [
      { key: "tab", cmd: toggle },
      { key: "shift+tab", cmd: toggle },
      ...(editing
        ? []
        : [
            { key: "up", cmd: () => scroll(-1) },
            { key: "down", cmd: () => scroll(1) },
            { key: "pageup", cmd: () => scroll(-1, true) },
            { key: "pagedown", cmd: () => scroll(1, true) },
            ...["left", "right", "h", "l"].map((key) => ({ key, cmd: () => setCancel((v) => !v) })),
            { key: "return", cmd: cancel ? props.onCancel : submit },
          ]),
    ],
  }))
  return (
    <SessionComposer
      title={t("tasks.runAgain.title")}
      source={t("tasks.runAgain.source", { title: props.taskTitle })}
      destination={t("quickTask.newWorktree", { target: props.target })}
      editor={editor}
      initialPrompt={form.opened.prompt}
      onEdit={(prompt) => form.patch({ prompt })}
      editing={editing}
      edit={() => setEditing(true)}
      action={t("tasks.runAgain.confirm")}
      cancelSelected={!editing && cancel}
      submit={submit}
      cancel={props.onCancel}
      legend={editing ? t("quickTask.editHint") : t("tasks.runAgain.footer")}
    />
  )
}

function show(dialog: DialogContext, opts: Options) {
  return showDialog<string>(
    dialog,
    (resolve) => <RunAgainDialogView {...opts} onConfirm={resolve} onCancel={() => resolve(undefined)} />,
    { signal: opts.signal },
  )
}
export const RunAgainDialog = { show }
