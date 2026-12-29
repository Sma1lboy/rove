import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ACTIONS, CHOICES, DIALOG_BODY } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { useEffect, useRef, useState } from "react"
import { t } from "../i18n/index.ts"
import { dayClock } from "../lib/when.ts"
import type { AppModel } from "../model.ts"
import { tc } from "../shell/tui-copy.ts"
import { closeDialog } from "../ui.ts"
import { ConfirmInline } from "../ui/controls/confirm-inline.tsx"
import { DialogShell } from "../ui/controls/dialogs.tsx"
import { SectionPending } from "../ui/controls/stale.tsx"
import { HINT, NOTES, noteClass } from "../ui/controls/text.ts"

interface FieldNote {
  readonly id?: number
  readonly at: string
  readonly author: string
  readonly text: string
}

function formatAt(at: string): string {
  const d = new Date(at)
  return Number.isNaN(d.getTime()) ? at : dayClock(d)
}

type NotesState =
  | { readonly kind: "loading" }
  | { readonly kind: "ready"; readonly notes: readonly FieldNote[] }
  | { readonly kind: "error"; readonly message: string }

export function FieldNotesDialog({ model, repo }: { model: AppModel; repo: string }) {
  const [state, setState] = useState<NotesState>({ kind: "loading" })
  const [cursor, setCursor] = useState(0)
  const [confirming, setConfirming] = useState<FieldNote | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  const list = useRef<HTMLUListElement>(null)

  const load = () =>
    model.client
      .request<{ notes: FieldNote[] }>("notes.list", { repo })
      .then((res) => setState({ kind: "ready", notes: res.notes }))
      .catch((err) => setState({ kind: "error", message: errorText(err) }))
  // biome-ignore lint/correctness/useExhaustiveDependencies: loads once per open
  useEffect(() => void load(), [])

  const notes = state.kind === "ready" ? state.notes : []
  useEffect(() => setCursor((c) => Math.max(0, Math.min(c, notes.length - 1))), [notes.length])
  // biome-ignore lint/correctness/useExhaustiveDependencies: the selected row scrolls into view as the cursor moves
  useEffect(() => {
    list.current?.querySelector(".is-selected")?.scrollIntoView({ block: "nearest" })
  }, [cursor])

  const ask = (note: FieldNote | undefined) => {
    setDeleteError(null)
    setConfirming(note ?? null)
  }
  const retire = async (note: FieldNote) => {
    if (note.id === undefined) return
    setDeleteError(null)
    setDeleting(true)
    try {
      /* act-ok: 3 delete confirm has busy */
      await model.client.request("notes.delete", { repo, id: note.id })
      setConfirming(null)
      await load()
    } catch (err) {
      setDeleteError(errorText(err))
    } finally {
      setDeleting(false)
    }
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (confirming) return
    if (e.key === "ArrowDown" || e.key === "j") setCursor((c) => Math.min(notes.length - 1, c + 1))
    else if (e.key === "ArrowUp" || e.key === "k") setCursor((c) => Math.max(0, c - 1))
    else if (e.key === "d" && notes[cursor]?.id !== undefined) ask(notes[cursor])
    else return
    e.preventDefault()
  }

  return (
    <DialogShell title={tc("tasks", "fieldNotes.title")} wide>
      <div className={DIALOG_BODY} onKeyDown={onKeyDown}>
        <p className="font-mono text-meta break-all text-muted-foreground">{repo}</p>
        {(state.kind === "loading" || state.kind === "error") && (
          <SectionPending
            failed={state.kind === "error"}
            error={state.kind === "error" ? state.message : ""}
            rows={3}
            row="h-12"
            onRetry={() => void load()}
          />
        )}
        {state.kind === "ready" && notes.length === 0 && (
          <p className="text-muted-foreground">{tc("tasks", "fieldNotes.empty")}</p>
        )}
        {notes.length > 0 && (
          <ul className={`${CHOICES} ${NOTES} ${staleClass(false)}`} ref={list}>
            {notes.map((note, i) => (
              <li key={`${note.at}:${i}`}>
                <button
                  type="button"
                  className={noteClass(i === cursor)}
                  onClick={() => setCursor(i)}
                  // biome-ignore lint/a11y/noAutofocus: the reader's keys need focus inside the dialog
                  autoFocus={i === 0}
                >
                  <span className="font-sans text-meta text-muted-foreground">
                    {[formatAt(note.at), note.author].filter(Boolean).join(" · ")}
                  </span>
                  <span className="text-ink whitespace-pre-wrap wrap-anywhere">{note.text}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {confirming && (
          <ConfirmInline
            title={tc("tasks", "fieldNotes.confirmDelete.title")}
            body={tc("tasks", "fieldNotes.confirmDelete.body", { text: confirming.text })}
            action={t("taskops.retire")}
            busy={deleting}
            onCancel={() => setConfirming(null)}
            onConfirm={() => void retire(confirming)}
          />
        )}
        <ErrorLine>{deleteError}</ErrorLine>
        {!confirming && (
          <>
            <p className={`keys-only ${HINT}`}>{tc("tasks", "fieldNotes.footerDeletable")}</p>
            <div className={ACTIONS}>
              <Button variant="link" onClick={closeDialog}>
                {t("taskops.close")}
              </Button>
              <Button tone="dangerQuiet" disabled={notes[cursor]?.id === undefined} onClick={() => ask(notes[cursor])}>
                {t("taskops.retire")}
              </Button>
            </div>
          </>
        )}
      </div>
    </DialogShell>
  )
}
