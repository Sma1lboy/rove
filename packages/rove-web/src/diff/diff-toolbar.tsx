import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon, type IconName } from "@sma1lboy/rove-ui/icon.tsx"
import type { ReactNode } from "react"
import { t } from "../i18n/index.ts"
import { useNarrow } from "../shell/layout.ts"

const FACT = "relative pl-4.5 before:absolute before:left-0 before:w-4.5 before:text-center before:content-['·']"

function Tool(props: { icon: IconName; label: string; onPress: () => void }) {
  if (useNarrow())
    return (
      <Button variant="pill" hit="none" className="min-h-11 text-foreground!" onClick={props.onPress}>
        <Icon name={props.icon} />
        {props.label}
      </Button>
    )
  return (
    <Button
      variant="icon"
      className="touch:size-11!"
      title={props.label}
      aria-label={props.label}
      onClick={props.onPress}
    >
      <Icon name={props.icon} />
    </Button>
  )
}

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
      className="flex flex-none flex-wrap items-center gap-x-3 gap-y-1 px-2 pt-1.5 font-sans text-meta"
    >
      {props.picker}
      <Button
        size="lg"
        aria-pressed={props.ignoreWs}
        title={t("review.ignoreWsHint")}
        className="opacity-60 aria-pressed:underline aria-pressed:opacity-100"
        onClick={props.onToggleWs}
      >
        {t("review.ignoreWs")}
      </Button>
      {props.search}
      {(props.files > 0 || props.onNextComment) && (
        <span className="flex min-w-0 basis-full items-center gap-x-2 narrow:flex-col narrow:items-stretch narrow:pt-1.5">
          {props.files > 0 && (
            <span className="min-w-0 flex-1 overflow-hidden text-muted-foreground">
              <span className="-ml-4.5 flex flex-wrap">
                <span className={FACT}>
                  {t(props.files === 1 ? "review.totalsOne" : "review.totals", {
                    files: props.files,
                    added: props.added,
                    removed: props.removed,
                  })}
                </span>
                <span className={FACT}>{t("review.viewedCount", { done: props.viewed, files: props.files })}</span>
                {props.shape && <span className={FACT}>{props.shape}</span>}
              </span>
            </span>
          )}
          <span className="ml-auto flex flex-none items-center narrow:ml-0 narrow:gap-x-5">
            {props.files > 1 && <Tool icon="file-next" label={t("review.nextFile")} onPress={props.onNextFile} />}
            {props.onNextComment && (
              <Tool icon="message-next" label={t("review.nextComment")} onPress={props.onNextComment} />
            )}
            {props.files > 1 && (
              <Tool
                icon={props.allFolded ? "list-tree" : "fold"}
                label={props.allFolded ? t("review.unfoldAll") : t("review.foldAll")}
                onPress={props.onFoldAll}
              />
            )}
          </span>
        </span>
      )}
    </div>
  )
}
