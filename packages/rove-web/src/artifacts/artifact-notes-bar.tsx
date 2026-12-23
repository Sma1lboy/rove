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
import { toast } from "../ui.ts"
import {
  type ArtifactNote,
  addNote,
  artifactNotes,
  clearNotes,
  dropNote,
  editNote,
  notesOf,
  reviewMessage,
} from "./artifact-notes.ts"
import { fileViewKey, notesAsked } from "./file-view-state.ts"

const drafts = new Map<string, { where: string; body: string }>()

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
  const [editing, setEditing] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [form, setFormState] = useState(() => drafts.get(key) ?? { where: "", body: "" })
  const [formKey, setFormKey] = useState(key)
  const grow = useGrow(form.body)
  if (formKey !== key) {
    setFormKey(key)
    setFormState(drafts.get(key) ?? { where: "", body: "" })
    setEditing(null)
  }
  const setForm = (next: { where: string; body: string }) => {
    drafts.set(key, next)
    setFormState(next)
  }

  const save = () => {
    const ok = editing
      ? editNote(taskId, path, editing, form.where, form.body)
      : addNote(taskId, path, form.where, form.body)
    if (!ok) return
    setEditing(null)
    setForm({ where: "", body: "" })
  }
  const startEdit = (note: ArtifactNote) => {
    setEditing(note.id)
    setForm({ where: note.where, body: note.body })
  }
  const send = async () => {
    if (sending) return
    const pendingBody = !editing && form.body.trim() ? form.body.trim() : null
    if (pendingBody) {
      addNote(taskId, path, form.where, pendingBody)
      setForm({ where: "", body: "" })
    }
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
    if (delivered === "sent") toast(t("artifactNotes.sent", { count: list.length }))
  }

  if (tucked && !open && notes.length === 0) return null
  return (
    <div className="flex max-h-1/2 min-h-0 flex-none flex-col border-t-hairline border-line font-sans text-meta">
      <div className="flex items-center gap-3 px-3 py-1.5 narrow:px-2">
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
        <div className="flex min-h-0 flex-col gap-1.5 overflow-y-auto px-3 pb-2 narrow:px-2">
          {notes.length > 0 && (
            <ul className="m-0 list-none p-0">
              {notes.map((note) => (
                <li key={note.id} className="flex items-baseline gap-2 py-1">
                  <p className="m-0 min-w-0 flex-1 whitespace-pre-wrap wrap-anywhere text-ink">
                    {note.where && <span className="text-muted-foreground">[{note.where}] </span>}
                    {note.body}
                  </p>
                  <Button hit="tight" onClick={() => startEdit(note)}>
                    {t("artifactNotes.edit")}
                  </Button>
                  <Button
                    hit="tight"
                    onClick={() => {
                      dropNote(taskId, path, note.id)
                      if (editing === note.id) setEditing(null)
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
            onChange={(e) => setForm({ ...form, where: e.target.value })}
          />
          <textarea
            ref={grow}
            className={`${INPUT} ${TEXTAREA}`}
            rows={2}
            value={form.body}
            placeholder={t("artifactNotes.body")}
            aria-label={t("artifactNotes.body")}
            onChange={(e) => setForm({ ...form, body: e.target.value })}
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
                  setEditing(null)
                  setForm({ where: "", body: "" })
                }}
              >
                {t("artifactNotes.cancel")}
              </Button>
            )}
            {notes.length > 0 && (
              <Button variant="link" className="ml-auto" onClick={() => clearNotes(taskId, path)}>
                {t("artifactNotes.clear")}
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
