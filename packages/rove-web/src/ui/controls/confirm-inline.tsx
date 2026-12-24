import { ConfirmInline as UiConfirmInline } from "@sma1lboy/rove-ui/confirm-inline.tsx"
import { SHEET_LIST, SHEET_SEP, Sheet, SheetRow } from "@sma1lboy/rove-ui/sheet.tsx"
import type { ComponentProps } from "react"
import { t } from "../../i18n/index.ts"
import { useNarrow } from "../../shell/layout.ts"

export function ConfirmInline(
  props: Omit<ComponentProps<typeof UiConfirmInline>, "cancelLabel" | "title" | "action"> & {
    title?: string
    action: string
  },
) {
  const phone = useNarrow()
  if (!phone) return <UiConfirmInline {...props} cancelLabel={t("dialog.cancel")} />
  const title = props.title ?? props.action
  return (
    <Sheet label={title} title={title} onClose={props.onCancel}>
      {(close) => (
        <div className={SHEET_LIST}>
          <p className="m-0 px-2 pb-3 font-sans text-meta leading-[1.45] text-muted-foreground">{props.body}</p>
          <hr className={SHEET_SEP} />
          <SheetRow
            tone={props.tone === "primary" ? "action" : "danger"}
            disabled={props.busy}
            onClick={() => {
              close()
              props.onConfirm()
            }}
          >
            {props.action}
          </SheetRow>
          <hr className={SHEET_SEP} />
          <SheetRow tone="cancel" onClick={close}>
            {t("dialog.cancel")}
          </SheetRow>
        </div>
      )}
    </Sheet>
  )
}
