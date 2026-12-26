/** @jsxImportSource @opentui/react */

import { TextAttributes } from "@opentui/core"
import type { ScrollBoxRenderable } from "@opentui/core"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import type { StoredFieldNote } from "@sma1lboy/rove-core/state/issues/field-notes.ts"
import { useEffect, useRef, useState } from "react"
import { useOptionalNotifications } from "../context/notifications"
import { useTheme } from "../context/theme"
import { useT } from "../i18n"
import { useBindings } from "../lib/keymap"
import { useCursorFollow } from "../lib/use-cursor-follow"
import { type DialogContext, showDialog, useDialog, useDialogPaddingX } from "../ui/dialog"
import { DialogConfirm } from "../ui/dialog-confirm"
import { FailureHint } from "./failure-hint"

interface FieldNotesIO {
  listFieldNotes(repo: string): Promise<readonly StoredFieldNote[]>
  deleteFieldNote(repo: string, id: number): Promise<boolean>
}

type LoadState =
  | { readonly kind: "loading" }
  | { readonly kind: "ready"; readonly notes: readonly StoredFieldNote[] }
  | { readonly kind: "error"; readonly message: string }

function formatAt(at: string): string {
  const d = new Date(at)
  if (Number.isNaN(d.getTime())) return at
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function FieldNotesDialogView(props: {
  repo: string
  load: () => Promise<readonly StoredFieldNote[]>
  remove?: (id: number) => Promise<boolean>
  onReopen?: () => void
  notifyError?: (message: string) => void
  onClose: () => void
}) {
  const { theme } = useTheme()
  const t = useT()
  const dialog = useDialog()
  const notif = useOptionalNotifications()
  const padX = useDialogPaddingX()
  const [state, setState] = useState<LoadState>({ kind: "loading" })
  const [cursor, setCursor] = useState(0)

  useEffect(() => {
    let live = true
    props
      .load()
      .then((notes) => {
        if (live) setState({ kind: "ready", notes })
      })
      .catch((err: unknown) => {
        if (live) setState({ kind: "error", message: err instanceof Error ? err.message : String(err) })
      })
    return () => {
      live = false
    }
  }, [props.load])

  const notes = state.kind === "ready" ? state.notes : []
  useEffect(() => {
    setCursor((c) => Math.max(0, Math.min(c, notes.length - 1)))
  }, [notes.length])

  const follow = useCursorFollow(cursor)
  const scrollRef = useRef<ScrollBoxRenderable | null>(null)
  const moveCursor = (delta: number): void => {
    if (notes.length === 0) return
    setCursor((c) => Math.max(0, Math.min(notes.length - 1, c + delta)))
  }

  function requestDelete(): void {
    const note = notes[cursor]
    const remove = props.remove
    if (!note || !remove || note.id === undefined) return
    const id = note.id
    void DialogConfirm.show(
      dialog,
      t("tasks.fieldNotes.confirmDelete.title"),
      t("tasks.fieldNotes.confirmDelete.body", { text: note.text }),
      undefined,
      undefined,
      { danger: true },
    ).then(async (confirmed) => {
      if (confirmed !== true) {
        props.onReopen?.()
        return
      }
      try {
        await remove(id)
      } catch (err) {
        const title = t("tasks.fieldNotes.deleteFailed", { error: errorMessage(err) })
        if (props.notifyError) props.notifyError(title)
        else notif?.notify({ kind: "error", taskId: "", tabId: "", title })
      }
      props.onReopen?.()
    })
  }

  useBindings(() => ({
    bindings: [
      { key: "up", cmd: () => moveCursor(-1) },
      { key: "down", cmd: () => moveCursor(1) },
      { key: "pageup", cmd: () => moveCursor(-(scrollRef.current?.viewport.height ?? 10)) },
      { key: "pagedown", cmd: () => moveCursor(scrollRef.current?.viewport.height ?? 10) },
      ...(props.remove ? [{ key: "d", cmd: () => requestDelete() }] : []),
    ],
  }))

  return (
    <box paddingLeft={padX} paddingRight={padX} gap={1} flexShrink={1}>
      <box flexDirection="row" justifyContent="space-between" flexShrink={0}>
        <box flexDirection="column" gap={0}>
          <text attributes={TextAttributes.BOLD} fg={theme.text}>
            {t("tasks.fieldNotes.title")}
          </text>
          <text fg={theme.textMuted} wrapMode="none">
            {props.repo}
          </text>
        </box>
        <text fg={theme.textMuted} onMouseUp={props.onClose}>
          esc
        </text>
      </box>
      <scrollbox
        ref={(r: ScrollBoxRenderable | null) => {
          scrollRef.current = r
          return follow.scrollRef(r)
        }}
        flexShrink={1}
        stickyScroll={false}
        verticalScrollbarOptions={{
          trackOptions: { backgroundColor: theme.backgroundDialog, foregroundColor: theme.borderActive },
        }}
      >
        <box gap={1} paddingRight={1}>
          {state.kind === "loading" ? <text fg={theme.textMuted}>{t("tasks.fieldNotes.loading")}</text> : null}
          {state.kind === "error" ? (
            <box>
              <text fg={theme.error}>{state.message}</text>
              <FailureHint />
            </box>
          ) : null}
          {state.kind === "ready" && notes.length === 0 ? (
            <text fg={theme.textMuted}>{t("tasks.fieldNotes.empty")}</text>
          ) : null}
          {notes.map((note, i) => {
            const selected = i === cursor
            return (
              <box key={`${note.at}:${i}`} gap={0} ref={follow.rowRef(i)} onMouseUp={() => setCursor(i)}>
                <text fg={theme.accent} wrapMode="none">
                  {`${selected ? "▸ " : "  "}${formatAt(note.at)} · ${note.author}`}
                </text>
                <text fg={selected ? theme.text : theme.textMuted}>{`  ${note.text}`}</text>
              </box>
            )
          })}
        </box>
      </scrollbox>
      <box paddingBottom={1} flexShrink={0}>
        <text fg={theme.textMuted}>
          {props.remove ? t("tasks.fieldNotes.footerDeletable") : t("tasks.fieldNotes.footer")}
        </text>
      </box>
    </box>
  )
}

function show(
  dialog: DialogContext,
  opts: { repo: string; orchestrator: FieldNotesIO; notifyError?: (message: string) => void },
): void {
  const { repo, orchestrator } = opts
  void showDialog<void>(dialog, (resolve) => (
    <FieldNotesDialogView
      repo={repo}
      load={() => orchestrator.listFieldNotes(repo)}
      remove={(id) => orchestrator.deleteFieldNote(repo, id)}
      onReopen={() => show(dialog, opts)}
      notifyError={opts.notifyError}
      onClose={() => resolve(undefined)}
    />
  ))
}

export const FieldNotesDialog = { show }
