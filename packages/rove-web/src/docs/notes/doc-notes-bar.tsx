import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { INPUT, TEXTAREA } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { useGrow } from "@sma1lboy/rove-ui/grow.ts"
import { Fold } from "@sma1lboy/rove-ui/motion.tsx"
import { Select } from "@sma1lboy/rove-ui/select.tsx"
import { useState } from "react"
import type { DocSession, TaskRow } from "rove-bridge/protocol"
import { t, useLocale } from "../../i18n/index.ts"
import { sendReply } from "../../inbox/inbox-peek.ts"
import type { AppModel } from "../../model.ts"
import { useStore } from "../../store.ts"
import { dropDraft } from "../../terminal/composer/form-draft.ts"
import { menu, toast } from "../../ui.ts"
import { Chip } from "../../ui/controls/chip.tsx"
import { NoteRow } from "../../ui/review/note-row.tsx"
import { PANE_SCROLL } from "../../ui/shell/pane.tsx"
import { followDoc, sessionName } from "./doc-followers.tsx"
import {
  type DocNote,
  type NotePlace,
  docNotes,
  dropNotes,
  dropSent,
  follow,
  linesLabel,
  noteFormKey,
  notesMessage,
  notesOn,
} from "./doc-notes.ts"
import { saveNote, useNoteForm } from "./use-doc-notes.ts"

const addressOf = ({ taskId, tabId }: Pick<DocSession, "taskId" | "tabId">): string => `${taskId}::${tabId}`

function pickOrder(sessions: readonly DocSession[], task: TaskRow, tabId: string | undefined): DocSession[] {
  const rank = (row: DocSession) => (row.taskId === task.id ? (row.tabId === tabId ? 0 : 1) : row.follow?.on ? 2 : 3)
  return [...sessions].sort((a, b) => rank(a) - rank(b))
}

export function DocNotesBar({
  model,
  task,
  docKey,
  name,
  sessions,
  path,
  text,
  onShow,
}: {
  model: AppModel
  task: TaskRow
  docKey: string
  name?: string
  sessions: readonly DocSession[] | undefined
  path: () => string
  text: () => string
  onShow: (place: NotePlace) => void
}) {
  useLocale()
  useStore(docNotes)
  const notes = notesOn(docKey)
  const form = useNoteForm(docKey)
  const { body, place, editing } = form.now
  const edited = notes.find((note) => note.id === editing)
  const writing = edited ?? place
  const [open, setOpen] = useState(false)
  const [sending, setSending] = useState(false)
  const [picked, setPicked] = useState<string | null>(null)
  const grow = useGrow(body)
  if (notes.length === 0 && !writing) return null

  const { tabId: ownTab = "tab-1" } = model.engineTarget(task.id)
  const own: DocSession = { taskId: task.id, tabId: ownTab, title: task.title, tab: null, follow: null }
  const ordered = pickOrder(sessions?.length ? sessions : [own], task, ownTab)
  const to = ordered.find((row) => addressOf(row) === picked) ?? ordered[0] ?? own
  const save = () => {
    if (saveNote(docKey, form.now, text())) form.clear()
  }
  const edit = (note: DocNote) => {
    save()
    form.patch({ editing: note.id, body: note.body, place: null })
  }
  const drop = (note: DocNote) => {
    dropNotes(docKey, [note.id])
    if (editing === note.id) form.clear()
  }
  const send = async () => {
    if (sending) return
    save()
    const list = notesOn(docKey).map((note) => follow(note, text()))
    if (list.length === 0) return
    setSending(true)
    const { taskId, tabId } = to
    const sent = await sendReply(model, taskId, tabId, notesMessage(path(), list), `doc-notes/${docKey}`)
    setSending(false)
    if (!sent) return
    dropSent(docKey, list)
    if (name) void followDoc(model, to, name, { why: "notes" }).catch(() => {})
    if (sent === "sent") toast(t("docNotes.sent", { session: sessionName(to) }))
  }

  const count = notes.length
  return (
    <div
      className="flex max-h-1/2 min-h-0 flex-none flex-col border-t-hairline border-line font-sans text-meta motion-safe:animate-rise-in"
      data-doc-notes=""
    >
      {count > 0 && (
        <div className="flex items-center gap-2 px-3 py-2 narrow:gap-4 narrow:px-2">
          <Button
            variant="row"
            className="flex flex-none items-center gap-2 text-left text-ink"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            <Chevron right={!open} />
            <span>{count === 1 ? t("docNotes.countOne") : t("docNotes.count", { count })}</span>
          </Button>
          <div className="flex min-w-0 flex-1 justify-end">
            <Select
              label={t("docNotes.to")}
              value={addressOf(to)}
              picks={ordered.map((row, i) => ({
                value: addressOf(row),
                label: i === 0 && row.taskId === task.id ? t("docNotes.thisSession") : sessionName(row),
              }))}
              onPick={setPicked}
              openMenu={menu.set}
            />
          </div>
          <Button size="lg" tone="primary" disabled={sending} onClick={() => void send()}>
            {sending ? t("docNotes.sending") : t("docNotes.send")}
          </Button>
        </div>
      )}
      <div className={PANE_SCROLL}>
        <Fold open={open}>
          <ul className="m-0 list-none p-0 pb-1">
            {notes.map((note) => (
              <NoteRow
                key={note.id}
                label={linesLabel(note)}
                body={note.body}
                chip={
                  note.fate === "changed" && (
                    <span title={t("docNotes.changedHint")}>
                      <Chip tone="warning">{t("docNotes.changed")}</Chip>
                    </span>
                  )
                }
                onShow={() => onShow(note)}
                onEdit={() => edit(note)}
                onDrop={() => drop(note)}
              />
            ))}
          </ul>
        </Fold>
        {writing && (
          <div className="flex flex-col gap-2 px-3 pt-2 pb-2 narrow:px-2" data-doc-note-form="">
            <p className="m-0 line-clamp-2 border-l-2 border-border-strong pl-2 wrap-anywhere text-muted-foreground">
              {writing.text}
            </p>
            <textarea
              ref={grow}
              className={`${INPUT} ${TEXTAREA}`}
              rows={2}
              value={body}
              placeholder={t("docNotes.body")}
              aria-label={t("docNotes.body")}
              onChange={(e) => form.patch({ body: e.target.value })}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || !(e.ctrlKey || e.metaKey)) return
                e.preventDefault()
                save()
              }}
            />
            <div className="flex items-center gap-2">
              <Button disabled={!body.trim()} onClick={save}>
                {t(edited ? "docNotes.save" : "docNotes.add")}
              </Button>
              <Button onClick={() => dropDraft(noteFormKey(docKey))}>{t("docNotes.cancel")}</Button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
