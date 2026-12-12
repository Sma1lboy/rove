import type { ReactNode } from "react"
import { t } from "./i18n/index.ts"
import { Button } from "./ui/button.tsx"

export function DiffToolbar(props: {
  picker: ReactNode
  search: ReactNode
  ignoreWs: boolean
  onToggleWs: () => void
  files: number
  shape: string
  added: number
  removed: number
  viewed: number
  allFolded: boolean
  onFoldAll: () => void
  onNextFile: () => void
  onNextComment: (() => void) | null
}) {
  return (
    <div
      data-align-controls
      className="flex flex-none flex-wrap items-center gap-x-3 gap-y-1 px-2 pt-1.5 font-mono text-meta"
    >
      {props.picker}
      <Button
        variant="toolbar"
        aria-pressed={props.ignoreWs}
        title={t("review.ignoreWsHint")}
        className="opacity-60 aria-pressed:underline aria-pressed:opacity-100"
        onClick={props.onToggleWs}
      >
        {t("review.ignoreWs")}
      </Button>
      {props.search}
      {props.files > 0 && (
        <span className="flex min-w-0 basis-full flex-wrap items-center gap-x-1.5 text-muted">
          {t(props.files === 1 ? "review.totalsOne" : "review.totals", {
            files: props.files,
            added: props.added,
            removed: props.removed,
          })}
          {props.shape && <span>· {props.shape}</span>}
          <span className="whitespace-nowrap">
            · {t("review.viewedCount", { done: props.viewed, files: props.files })}
          </span>
        </span>
      )}
      <span className="ml-auto flex items-center gap-x-3">
        {props.files > 1 && (
          <Button variant="toolbar" onClick={props.onNextFile}>
            {t("review.nextFile")}
          </Button>
        )}
        {props.onNextComment && (
          <Button variant="toolbar" onClick={props.onNextComment}>
            {t("review.nextComment")}
          </Button>
        )}
        {props.files > 1 && (
          <Button variant="toolbar" onClick={props.onFoldAll}>
            {props.allFolded ? t("review.unfoldAll") : t("review.foldAll")}
          </Button>
        )}
      </span>
    </div>
  )
}
