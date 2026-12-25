import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon, type IconName } from "@sma1lboy/rove-ui/icon.tsx"
import { Switch } from "@sma1lboy/rove-ui/switch.tsx"
import type { ReactNode } from "react"
import { t } from "../i18n/index.ts"

function Tool(props: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Button variant="icon" title={props.label} aria-label={props.label} onClick={props.onPress}>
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
      <span className="flex items-center gap-1.5 text-muted-foreground" title={t("review.ignoreWsHint")}>
        <Switch on={props.ignoreWs} aria-label={t("review.ignoreWs")} onClick={props.onToggleWs} />
        {t("review.ignoreWs")}
      </span>
      {props.search}
      <span className="flex min-w-0 basis-full items-center gap-x-2">
        {props.files > 0 && (
          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 text-muted-foreground">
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
        <span className="ml-auto flex flex-none items-center">
          {props.files > 1 && <Tool icon="arrow-down" label={t("review.nextFile")} onPress={props.onNextFile} />}
          {props.onNextComment && <Tool icon="message" label={t("review.nextComment")} onPress={props.onNextComment} />}
          {props.files > 1 && (
            <Tool
              icon={props.allFolded ? "expand" : "collapse"}
              label={props.allFolded ? t("review.unfoldAll") : t("review.foldAll")}
              onPress={props.onFoldAll}
            />
          )}
        </span>
      </span>
    </div>
  )
}
