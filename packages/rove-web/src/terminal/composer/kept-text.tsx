import { ACTIONS, DIALOG_BODY, INPUT, TEXTAREA } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { t } from "../../i18n/index.ts"
import { dialog, toast } from "../../ui.ts"
import { CopyButton } from "../../ui/controls/copy-button.tsx"
import { DialogShell } from "../../ui/controls/dialogs.tsx"
import { HINT } from "../../ui/controls/text.ts"

export async function keepText(text: string, why: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
    toast(t("quote.kept", { why }), "error")
  } catch {
    dialog.set(
      <DialogShell title={t("quote.keptTitle")} wide keeps>
        <div className={DIALOG_BODY}>
          <p className={HINT}>{why}</p>
          <textarea
            className={`${INPUT} ${TEXTAREA}`}
            readOnly
            rows={8}
            aria-label={t("quote.keptTitle")}
            value={text}
            onFocus={(e) => e.currentTarget.select()}
          />
          <div className={ACTIONS}>
            <CopyButton tone="primary" label={t("quote.copy")} text={text}>
              {t("quote.copy")}
            </CopyButton>
          </div>
        </div>
      </DialogShell>,
    )
  }
}
