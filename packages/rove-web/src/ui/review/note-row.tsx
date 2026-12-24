import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import type { ReactNode } from "react"
import { t } from "../../i18n/index.ts"

export function NoteRow(props: {
  label: string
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
          {props.label}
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
