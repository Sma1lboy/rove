import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { t } from "../../i18n/index.ts"
import { CopyButton } from "../../ui/controls/copy-button.tsx"

const MOST_SHOWN = 100_000

export function ValueStrip(props: {
  label: string
  copyLabel?: string
  value: () => string
  body: string | null
  onClose: () => void
}) {
  const { label, body } = props
  return (
    <section
      aria-label={label}
      className="flex max-h-2/5 flex-none flex-col border-t-hairline border-border bg-card motion-safe:animate-options-in"
    >
      <div className="flex items-center gap-0.5 py-0.5 pr-1 pl-3">
        <span className="min-w-0 flex-1 truncate font-mono text-meta text-muted-foreground select-text" title={label}>
          {label}
        </span>
        {props.copyLabel && <CopyButton text={label} label={props.copyLabel} icon="sm" />}
        <Button variant="icon" aria-label={t("dataView.close")} title={t("dataView.close")} onClick={props.onClose}>
          <Icon name="close" />
        </Button>
      </div>
      {body !== null && (
        <pre className="m-0 min-h-0 flex-1 overflow-auto px-3 pb-2 font-mono text-meta wrap-anywhere whitespace-pre-wrap select-text">
          {body === "" ? (
            <span className="text-subtle-foreground">{t("dataView.emptyCell")}</span>
          ) : (
            body.slice(0, MOST_SHOWN)
          )}
        </pre>
      )}
      <div className="flex flex-none px-3 pb-2">
        <CopyButton text={props.value} label={t("dataView.copyValue")} size="sm">
          {t("dataView.copyValue")}
        </CopyButton>
      </div>
    </section>
  )
}
