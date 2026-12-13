import { useEffect, useRef, useState } from "react"
import { t } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { tc } from "./tui-copy.ts"
import { closeDialog } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { DialogShell, errorText } from "./ui/dialogs.tsx"
import { ErrorLine } from "./ui/error-line.tsx"
import { CHOICES } from "./ui/form.ts"
import { DIALOG_BODY } from "./ui/overlay.ts"
import { Pending, staleClass } from "./ui/stale.tsx"
import { ACTIONS, HINT, INSET_BOX, LINK, NOTES, noteClass } from "./ui/text.ts"

interface FieldNote {
  readonly id?: number
  readonly at: string
  readonly author: string
  readonly text: string
}

function formatAt(at: string): string {
  const d = new Date(at)
  if (Number.isNaN(d.getTime())) return at
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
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

  const retire = async (note: FieldNote) => {
    if (note.id === undefined) return
    setDeleteError(null)
    try {
      await model.client.request("notes.delete", { repo, id: note.id })
      setConfirming(null)
      await load()
    } catch (err) {
      setDeleteError(errorText(err))
    }
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (confirming) return
    if (e.key === "ArrowDown" || e.key === "j") setCursor((c) => Math.min(notes.length - 1, c + 1))
    else if (e.key === "ArrowUp" || e.key === "k") setCursor((c) => Math.max(0, c - 1))
    else if (e.key === "d" && notes[cursor]?.id !== undefined) setConfirming(notes[cursor] ?? null)
    else return
    e.preventDefault()
  }

  return (
    <DialogShell title={tc("tasks", "fieldNotes.title")} wide>
      <div className={DIALOG_BODY} onKeyDown={onKeyDown}>
        <p className="font-mono text-meta break-all text-muted-foreground">{repo}</p>
        {state.kind === "loading" && <Pending rows={3} row="h-12" />}
        {state.kind === "error" && <ErrorLine>{state.message}</ErrorLine>}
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
                  <span className="font-mono text-meta whitespace-pre text-primary">
                    {i === cursor ? "▸ " : "  "}
                    {formatAt(note.at)}, {note.author}
                  </span>
                  <span className="text-ink whitespace-pre-wrap wrap-anywhere">{note.text}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {confirming && (
          <div className={INSET_BOX}>
            <p>
              <strong>{tc("tasks", "fieldNotes.confirmDelete.title")}</strong>
            </p>
            <p className="text-muted-foreground">
              {tc("tasks", "fieldNotes.confirmDelete.body", { text: confirming.text })}
            </p>
            <ErrorLine>{deleteError}</ErrorLine>
            <div className={ACTIONS}>
              <button type="button" className={LINK} onClick={() => setConfirming(null)}>
                {t("dialog.cancel")}
              </button>
              <Button tone="danger" onClick={() => void retire(confirming)}>
                {t("taskops.retire")}
              </Button>
            </div>
          </div>
        )}
        {!confirming && (
          <>
            <p className={`keys-only ${HINT}`}>{tc("tasks", "fieldNotes.footerDeletable")}</p>
            <div className={ACTIONS}>
              <button
                type="button"
                className={LINK}
                disabled={notes[cursor]?.id === undefined}
                onClick={() => setConfirming(notes[cursor] ?? null)}
              >
                {t("taskops.retire")}
              </button>
              <button type="button" className={LINK} onClick={closeDialog}>
                {t("taskops.close")}
              </button>
            </div>
          </>
        )}
      </div>
    </DialogShell>
  )
}
