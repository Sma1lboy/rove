import { t } from "../i18n/index.ts"
import type { Note } from "../review/review-notes.ts"
import { Button } from "../ui/button.tsx"
import { DIFF_NOTE_TEXT, OLD_GUTTER, diffRowClass } from "../ui/diff-row.ts"
import { Mark } from "../ui/glyph.tsx"

export function DiffRowActions(props: {
  showRange: boolean
  ranged: boolean
  onComment: () => void
  onRange: () => void
  onAsk: () => void
}) {
  return (
    <div className="absolute top-full right-3 z-1 flex gap-1.5">
      <Button
        variant="floating"
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => {
          e.stopPropagation()
          props.onComment()
        }}
      >
        {t("review.comment")}
      </Button>
      {props.showRange && (
        <Button
          variant="floating"
          onClick={(e) => {
            e.stopPropagation()
            props.onRange()
          }}
        >
          {t("review.range")}
        </Button>
      )}
      {props.ranged && (
        <Button
          variant="floating"
          title={t("preview.askInChatHint")}
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => {
            e.stopPropagation()
            props.onAsk()
          }}
        >
          {t("preview.askInChat")}
        </Button>
      )}
    </div>
  )
}

export function DiffNoteLine({ note, onEdit }: { note: Note; onEdit: () => void }) {
  return (
    <Button
      variant="row"
      className={`${diffRowClass("note", { cursor: false, noted: false })} w-full text-left`}
      onClick={onEdit}
    >
      <span className={OLD_GUTTER} />
      <span />
      <span className="text-primary">
        <Mark is="dot" />
      </span>
      <span className={DIFF_NOTE_TEXT}>{note.body}</span>
    </Button>
  )
}
