import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { Fold } from "@sma1lboy/rove-ui/motion.tsx"
import { useMemo, useState } from "react"
import type { BridgeClient } from "../bridge.ts"
import { t, useLocale } from "../i18n/index.ts"
import { Chip } from "../ui/controls/chip.tsx"
import { NoteRow } from "../ui/review/note-row.tsx"
import { PANE_SCROLL } from "../ui/shell/pane.tsx"
import type { NoteDraft } from "./note-drafts.ts"
import { useNoteFates } from "./note-fate.ts"
import { type Note, type NoteFate, noteLabel } from "./review-notes.ts"

const NONE: readonly Note[] = []

function SentChip({ fate }: { fate: NoteFate | undefined }) {
  if (fate === "changed")
    return (
      <span title={t("review.sentChangedHint")}>
        <Chip tone="success">{t("review.sentChanged")}</Chip>
      </span>
    )
  return <Chip tone="muted">{t(fate === "same" ? "review.sentSame" : "review.sentOnly")}</Chip>
}

export function ReviewTray(props: {
  client: BridgeClient
  taskId: string
  nonce: number
  notes: readonly Note[]
  drafts: readonly NoteDraft[]
  sending: boolean
  working: boolean
  agent: string
  onShow: (note: Note) => void
  onEdit: (note: Note) => void
  onDrop: (notes: readonly Note[]) => void
  onShowDraft: (draft: NoteDraft) => void
  onDropDraft: (draft: NoteDraft) => void
  onSend: () => void
}) {
  useLocale()
  const { notes, drafts, sending } = props
  const [open, setOpen] = useState(false)
  const unsent = useMemo(() => notes.filter((note) => note.sentAt === undefined), [notes])
  const sent = useMemo(
    () => notes.filter((note) => note.sentAt !== undefined).sort((a, b) => (b.sentAt ?? 0) - (a.sentAt ?? 0)),
    [notes],
  )
  const fates = useNoteFates(props.client, props.taskId, open ? notes : NONE, props.nonce)
  if (notes.length === 0 && drafts.length === 0) return null
  const count = unsent.length
  const parts = [
    ...(count > 0 ? [t("review.count", { count })] : []),
    ...(drafts.length > 0 ? [t("review.unfinishedCount", { count: drafts.length })] : []),
    ...(sent.length > 0 ? [t("review.sentCount", { count: sent.length })] : []),
    ...(sent.length > 0 && props.working ? [t("review.working", { agent: props.agent })] : []),
  ]
  return (
    <div className="flex max-h-2/5 min-h-0 flex-none flex-col border-t-hairline border-line font-sans text-meta motion-safe:animate-rise-in">
      <div className="flex items-center gap-3 px-3 py-2 narrow:px-2">
        <Button
          variant="row"
          className="flex min-w-0 flex-1 items-center gap-2 text-left text-ink"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <Chevron right={!open} />
          <span className="min-w-0 truncate">{parts.join(" · ")}</span>
        </Button>
        {count > 0 && (
          <Button disabled={sending} onClick={props.onSend}>
            {sending ? t("review.sending") : t("review.send", { agent: props.agent })}
          </Button>
        )}
      </div>
      <div className={PANE_SCROLL}>
        <Fold open={open}>
          <ul className="m-0 list-none p-0 pb-1">
            {drafts.map((draft) => (
              <NoteRow
                key={draft.key}
                label={noteLabel(draft)}
                chip={<Chip tone="warning">{t("review.unfinished")}</Chip>}
                onShow={() => props.onShowDraft(draft)}
                onDrop={() => props.onDropDraft(draft)}
              />
            ))}
            {unsent.map((note) => (
              <NoteRow
                key={note.id}
                label={noteLabel(note)}
                body={note.body}
                chip={
                  fates.get(note.id) === "changed" && (
                    <span title={t("review.movedHint")}>
                      <Chip tone="warning">{t("review.moved")}</Chip>
                    </span>
                  )
                }
                onShow={() => props.onShow(note)}
                onEdit={() => props.onEdit(note)}
                onDrop={() => props.onDrop([note])}
              />
            ))}
            {sent.length > 0 && (
              <li className="flex items-center justify-between px-3 pt-2 text-muted-foreground narrow:px-2">
                <span>{t("review.sentTitle")}</span>
                <Button variant="link" onClick={() => props.onDrop(sent)}>
                  {t("review.clearSent")}
                </Button>
              </li>
            )}
            {sent.map((note) => (
              <NoteRow
                key={note.id}
                label={noteLabel(note)}
                body={note.body}
                chip={<SentChip fate={fates.get(note.id)} />}
                onShow={() => props.onShow(note)}
                onDrop={() => props.onDrop([note])}
              />
            ))}
          </ul>
        </Fold>
      </div>
    </div>
  )
}
