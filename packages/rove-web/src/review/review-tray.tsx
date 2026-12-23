import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { Fold } from "@sma1lboy/rove-ui/motion.tsx"
import { type ReactNode, useMemo, useState } from "react"
import type { BridgeClient } from "../bridge.ts"
import { t, useLocale } from "../i18n/index.ts"
import { Chip } from "../ui/controls/chip.tsx"
import type { NoteDraft } from "./note-drafts.ts"
import { useNoteFates } from "./note-fate.ts"
import { type Note, type NoteFate, type NotePlace, noteLabel } from "./review-notes.ts"

const NONE: readonly Note[] = []

function Row(props: {
  place: NotePlace
  body?: string
  chip?: ReactNode
  onShow: () => void
  onEdit?: () => void
  onDrop: () => void
}) {
  return (
    <li className="flex flex-col gap-0.5 px-3 py-1 narrow:px-2">
      <div className="flex items-baseline gap-2">
        <Button
          variant="row"
          className="min-w-0 flex-1 truncate text-left text-ink hover:underline"
          title={t("review.show")}
          onClick={props.onShow}
        >
          {noteLabel(props.place)}
        </Button>
        {props.chip}
        {props.onEdit && (
          <Button variant="icon" aria-label={t("review.edit")} title={t("review.edit")} onClick={props.onEdit}>
            <Icon name="edit" />
          </Button>
        )}
        <Button variant="icon" aria-label={t("review.drop")} title={t("review.drop")} onClick={props.onDrop}>
          <Icon name="delete" />
        </Button>
      </div>
      {props.body !== undefined && (
        <p className="m-0 line-clamp-2 whitespace-pre-wrap wrap-anywhere text-muted-foreground">{props.body}</p>
      )}
    </li>
  )
}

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
    ...(count > 0 ? [t(count === 1 ? "review.countOne" : "review.count", { count })] : []),
    ...(drafts.length > 0 ? [t("review.unfinishedCount", { count: drafts.length })] : []),
    ...(sent.length > 0 ? [t("review.sentCount", { count: sent.length })] : []),
    ...(sent.length > 0 && props.working ? [t("review.working")] : []),
  ]
  return (
    <div className="flex max-h-2/5 min-h-0 flex-none flex-col border-t-hairline border-line font-sans text-meta motion-safe:animate-rise-in">
      <div className="flex items-center gap-3 px-3 py-1.5 narrow:px-2">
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
            {sending ? t("review.sending") : t("review.send", { count })}
          </Button>
        )}
      </div>
      <div className="min-h-0 overflow-y-auto">
        <Fold open={open}>
          <ul className="m-0 list-none p-0 pb-1">
            {drafts.map((draft) => (
              <Row
                key={draft.key}
                place={draft}
                chip={<Chip tone="warning">{t("review.unfinished")}</Chip>}
                onShow={() => props.onShowDraft(draft)}
                onDrop={() => props.onDropDraft(draft)}
              />
            ))}
            {unsent.map((note) => (
              <Row
                key={note.id}
                place={note}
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
                <Button hit="tight" onClick={() => props.onDrop(sent)}>
                  {t("review.clearSent")}
                </Button>
              </li>
            )}
            {sent.map((note) => (
              <Row
                key={note.id}
                place={note}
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
