/** @jsxImportSource @opentui/react */

import type { TextareaRenderable } from "@opentui/core"
import type { ReactNode, RefObject } from "react"
import { useTheme } from "../context/theme"
import { useT } from "../i18n"
import { useTerminalSize } from "../lib/use-terminal-size"
import { useDialogPaddingX } from "../ui/dialog"
import { DialogBody } from "../ui/dialog-body"
import { DialogActions, DialogField, DialogFooter, DialogHeader } from "../ui/dialog-parts"

export function SessionComposer(props: {
  title: string
  source?: string
  destination?: string
  message?: string
  initialPrompt?: string
  editor: RefObject<TextareaRenderable | null>
  editing: boolean
  edit: () => void
  action?: string
  leave?: () => void
  onEdit?: (prompt: string) => void
  cancelSelected?: boolean
  submit: () => void
  cancel: () => void
  legend: string
  children?: ReactNode
  attachments?: ReactNode
}) {
  const { theme } = useTheme()
  const t = useT()
  const pad = useDialogPaddingX()
  const height = useTerminalSize().height
  return (
    <box paddingLeft={pad} paddingRight={pad}>
      <DialogHeader title={props.title} onClose={props.cancel} />
      {props.source ? (
        <text fg={theme.textMuted} wrapMode="none" truncate flexShrink={0}>
          {props.source}
        </text>
      ) : null}
      {props.destination ? (
        <text fg={theme.primary} wrapMode="word" flexShrink={0}>
          {props.destination}
        </text>
      ) : null}
      <DialogBody>
        <box flexShrink={0}>
          <DialogField focused={props.editing}>
            {props.message !== undefined ? (
              <text fg={theme.text} wrapMode="word">
                {props.message}
              </text>
            ) : (
              <textarea
                ref={props.editor}
                initialValue={props.initialPrompt ?? ""}
                placeholder={t("quickTask.promptPlaceholder")}
                height={Math.max(2, Math.min(props.initialPrompt ? 8 : 3, height - 20))}
                wrapMode="word"
                focused={props.editing}
                onMouseUp={props.edit}
                keyBindings={[{ name: "return", action: "submit" }]}
                onContentChange={() => {
                  if (props.editor.current) props.onEdit?.(props.editor.current.plainText)
                }}
                onSubmit={props.submit}
              />
            )}
            {props.attachments}
            {props.action ? (
              <box flexDirection="row" justifyContent="flex-end" gap={2}>
                {props.leave ? (
                  <DialogActions
                    paddingTop={0}
                    paddingBottom={0}
                    label={t("quickTask.leave")}
                    focused={false}
                    onPress={props.leave}
                  />
                ) : null}
                {props.cancelSelected !== undefined ? (
                  <DialogActions
                    paddingTop={0}
                    paddingBottom={0}
                    label={t("common.cancel")}
                    focused={props.cancelSelected}
                    onPress={props.cancel}
                  />
                ) : null}
                <DialogActions
                  paddingTop={0}
                  paddingBottom={0}
                  label={props.action}
                  focused={!props.editing && !props.cancelSelected}
                  onPress={props.submit}
                />
              </box>
            ) : null}
          </DialogField>
          {props.children}
        </box>
      </DialogBody>
      <DialogFooter>{props.legend}</DialogFooter>
    </box>
  )
}
