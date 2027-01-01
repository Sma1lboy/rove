import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { INPUT, TEXTAREA } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { useGrow } from "@sma1lboy/rove-ui/grow.ts"
import { useState } from "react"
import { resolveTaskTabId } from "../browser/browser-deliver.ts"
import { t, useLocale } from "../i18n/index.ts"
import { sendReply } from "../inbox/inbox-peek.ts"
import type { AppModel } from "../model.ts"
import { useStore } from "../store.ts"
import { dropDraft, useFormDraft } from "../terminal/composer/form-draft.ts"
import { setDraft } from "../terminal/composer/term-drafts.ts"
import { toast } from "../ui.ts"
import { addNote, artifactNotes, clearNotes, dropNote, editNote, notesOf, reviewMessage } from "./artifact-notes.ts"
import { fileViewKey, notesAsked } from "./file-view-state.ts"

const BLANK = { where: "", body: "" }

export function ArtifactNotesBar({
  model,
  taskId: shownId,
  path: shownPath,
  to,
  tucked = false,
}: {
  model: AppModel
  taskId: string
  path: string
  to?: { readonly taskId: string; readonly path: string }
  tucked?: boolean
}) {
  useLocale()
  useStore(artifactNotes)
  const { taskId, path } = to ?? { taskId: shownId, path: shownPath }
  const notes = notesOf(taskId, path)
  const key = fileViewKey(shownId, shownPath)
  const asked = useStore(notesAsked) === key
  const [opened, setOpen] = useState(false)
  const open = opened || asked
  const [sending, setSending] = useState(false)
  const noteKey = (id = "new") => `form/artifact-note/${key}/${id}`
  const picked = useFormDraft(`form/artifact-note/${key}`, { editing: "" })
  const edited = notes.find((note) => note.id === picked.now.editing)
  const editing = edited?.id
  const { now: form, patch: setForm, clear } = useFormDraft(noteKey(editing), edited ?? BLANK)
  const grow = useGrow(form.body)

  const save = () => {
    const ok = editing
      ? editNote(taskId, path, editing, form.where, form.body)
      : addNote(taskId, path, form.where, form.body)
    if (!ok) return
    clear()
    picked.clear()
  }
  const forgetEdits = () => {
    picked.clear()
    for (const note of notes) setDraft(noteKey(note.id), "")
  }
  const send = async () => {
    if (sending) return
    save()
    const list = notesOf(taskId, path)
    const message = reviewMessage(path, list)
    if (!message) return
    const tabId = model.engineTarget(taskId).tabId ?? resolveTaskTabId(model, taskId) ?? undefined
    if (!tabId) {
      toast(t("artifactNotes.noSession"), "error")
      return
    }
    setSending(true)
    const delivered = await sendReply(model, taskId, tabId, message, `notes/${taskId}/${path}`)
    setSending(false)
    if (!delivered) return
    clearNotes(taskId, path)
    forgetEdits()
    if (delivered === "sent") toast(t("artifactNotes.sent", { count: list.length }))
  }

  if (tucked && !open && notes.length === 0 && !form.where.trim() && !form.body.trim()) return null
  return (
    <div className="flex max-h-1/2 min-h-0 flex-none flex-col border-t-hairline border-line font-sans text-meta">
      <div className="flex items-center gap-3 px-3 py-2 narrow:px-2">
        <Button
          variant="row"
          className="flex min-w-0 flex-1 items-center gap-2 text-left text-ink"
          aria-expanded={open}
          onClick={() => {
            if (asked) notesAsked.set(null)
            setOpen(!open)
          }}
        >
          <Chevron right={!open} />
          <span>{notes.length > 0 ? t("artifactNotes.count", { count: notes.length }) : t("artifactNotes.title")}</span>
        </Button>
        {notes.length > 0 && (
          <Button disabled={sending} onClick={() => void send()}>
            {sending ? t("artifactNotes.sending") : t("artifactNotes.send")}
          </Button>
        )}
      </div>
      {open && (
        <div className="flex min-h-0 flex-col gap-2 overflow-y-auto px-3 pb-2 narrow:px-2">
          {notes.length > 0 && (
            <ul className="m-0 list-none p-0">
              {notes.map((note) => (
                <li key={note.id} className="flex items-baseline gap-2 py-1">
                  <p className="m-0 min-w-0 flex-1 whitespace-pre-wrap wrap-anywhere text-ink">
                    {note.where && <span className="text-muted-foreground">[{note.where}] </span>}
                    {note.body}
                  </p>
                  <Button hit="tight" onClick={() => picked.patch({ editing: note.id })}>
                    {t("artifactNotes.edit")}
                  </Button>
                  <Button
                    hit="tight"
                    onClick={() => {
                      dropNote(taskId, path, note.id)
                      setDraft(noteKey(note.id), "")
                    }}
                  >
                    {t("artifactNotes.drop")}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <input
            className={INPUT}
            value={form.where}
            placeholder={t("artifactNotes.where")}
            aria-label={t("artifactNotes.where")}
            onChange={(e) => setForm({ where: e.target.value })}
          />
          <textarea
            ref={grow}
            className={`${INPUT} ${TEXTAREA}`}
            rows={2}
            value={form.body}
            placeholder={t("artifactNotes.body")}
            aria-label={t("artifactNotes.body")}
            onChange={(e) => setForm({ body: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                e.preventDefault()
                save()
              }
            }}
          />
          <div className="flex items-center gap-2">
            <Button hit="tight" disabled={!form.body.trim()} onClick={save}>
              {editing ? t("artifactNotes.save") : t("artifactNotes.add")}
            </Button>
            {editing && (
              <Button
                hit="tight"
                onClick={() => {
                  picked.clear()
                  dropDraft(noteKey(editing), () => picked.patch({ editing }))
                }}
              >
                {t("artifactNotes.cancel")}
              </Button>
            )}
            {notes.length > 0 && (
              <Button
                variant="link"
                className="ml-auto"
                onClick={() => {
                  clearNotes(taskId, path)
                  forgetEdits()
                }}
              >
                {t("artifactNotes.clear")}
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
