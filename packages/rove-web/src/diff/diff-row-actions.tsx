import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { t } from "../i18n/index.ts"
import type { Note } from "../review/review-notes.ts"
import { DIFF_NOTE_TEXT, OLD_GUTTER, diffRowClass } from "../ui/review/diff-row.ts"

export function DiffRowActions(props: {
  showRange: boolean
  above: boolean
  onNote: () => void
  onRange: () => void
  onAsk: () => void
}) {
  return (
    <div
      data-selection-actions=""
      className={`absolute right-3 z-1 flex gap-1 ${props.above ? "bottom-full" : "top-full"}`}
    >
      <Button
        variant="floating"
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => {
          e.stopPropagation()
          props.onNote()
        }}
      >
        {t("review.note")}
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
